/**
 * SSLCommerz payment integration suite (PAY-001..PAY-023 core paths).
 *
 * Runs the real Express app in-process against a local mock SSLCommerz
 * gateway (session creation, Order Validation API, Transaction Query API).
 * Gateway base URLs are redirected via env overrides that the client only
 * honors outside production. Fixtures are unique per run and removed in
 * `after()`.
 *
 * Run: npm test   (from server/)
 */
import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { ObjectId } from "mongodb";

process.env.CRON_SECRET = process.env.CRON_SECRET || "test-cron-secret-0123456789";
process.env.SSLCOMMERZ_STORE_ID = "testbox";
process.env.SSLCOMMERZ_STORE_PASSWORD = "qwerty";
process.env.SSLCOMMERZ_IS_SANDBOX = "true";
process.env.SSLCOMMERZ_TIMEOUT_MS = "1500";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "mhsaim@outlook.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin098";

// --- Mock SSLCommerz gateway state -----------------------------------------
const mockSessions = new Map<string, { amount: string; currency: string; store_id: string }>();
const mockValidations = new Map<string, Record<string, unknown>>();
let sessionMode: "success" | "fail" | "hang" = "success";
let validationMode: "ok" | "down" = "ok";
let queryFound = true;

function mintValId(tranId: string): string {
  const valId = `VAL-${tranId}`;
  const session = mockSessions.get(tranId);
  mockValidations.set(valId, {
    APIConnect: "DONE",
    status: "VALID",
    tran_id: tranId,
    val_id: valId,
    amount: session?.amount ?? "300.00",
    currency: session?.currency ?? "BDT",
    store_id: "testbox",
    bank_tran_id: `BANK-${tranId}`,
    card_type: "VISA",
    card_issuer: "Mock Bank",
    card_brand: "VISA",
    risk_level: 0,
    risk_title: "Risk is low",
    tran_date: "2026-12-28 10:00:00",
  });
  return valId;
}

let mockServer: Server;
let mockPort = 0;

async function startMockGateway(): Promise<void> {
  mockServer = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "POST" && url.pathname === "/gwprocess/v4/api.php") {
      const modeAtStart = sessionMode;
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        const form = new URLSearchParams(body);
        const tranId = form.get("tran_id") ?? "";
        if (modeAtStart === "hang") {
          // Never respond; the client timeout (1.5s in tests) aborts.
          return;
        }
        if (modeAtStart === "fail") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ status: "FAILED", failedreason: "mock decline" }));
          return;
        }
        mockSessions.set(tranId, {
          amount: form.get("total_amount") ?? "",
          currency: form.get("currency") ?? "",
          store_id: form.get("store_id") ?? "",
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "SUCCESS",
            GatewayPageURL: `http://127.0.0.1:${mockPort}/pay?tran=${tranId}`,
            sessionkey: `SESS-${tranId}`,
          }),
        );
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/validator/api/validationserverAPI.php") {
      if (validationMode === "down") {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("mock validation down");
        return;
      }
      const valId = url.searchParams.get("val_id") ?? "";
      const payload = mockValidations.get(valId);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload ?? { APIConnect: "DONE", status: "INVALID_TRANSACTION" }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/validator/api/merchantTransIDvalidationAPI.php") {
      const tranId = url.searchParams.get("tran_id") ?? "";
      const session = mockSessions.get(tranId);
      res.writeHead(200, { "Content-Type": "application/json" });
      if (!queryFound || !session) {
        res.end(JSON.stringify({ APIConnect: "DONE", element: [] }));
        return;
      }
      res.end(
        JSON.stringify({
          APIConnect: "DONE",
          element: [
            {
              status: "VALID",
              tran_id: tranId,
              val_id: mintValId(tranId),
              amount: session.amount,
              currency: session.currency,
              bank_tran_id: `BANK-${tranId}`,
              card_type: "VISA",
              risk_level: 0,
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
  await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
  mockPort = (mockServer.address() as any).port;
  process.env.SSLCOMMERZ_GATEWAY_BASE_URL = `http://127.0.0.1:${mockPort}`;
  process.env.SSLCOMMERZ_VALIDATION_BASE_URL = `http://127.0.0.1:${mockPort}`;
}

// --- App / fixtures ---------------------------------------------------------

let baseUrl = "";
let server: any;
let adminToken = "";
let db: any;
let client: any;

const fixture = {
  stations: [] as string[],
  routeId: "",
  trainId: "",
  coaches: [] as string[],
  generalSeats: [] as string[],
  schedules: [] as string[],
  userIds: [] as string[],
  bookingIds: [] as string[],
  paymentIds: [] as string[],
  transactionIds: [] as string[],
};

let keySeq = 0;
function idemKey(): string {
  keySeq += 1;
  return `pay-test-key-${keySeq}-${randomBytes(4).toString("hex")}`;
}

async function api(path: string, opts: any = {}): Promise<{ status: number; json: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || "GET",
    headers: {
      ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json };
}

async function signIn(email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
      Referer: "http://localhost:3000/login",
    },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `sign-in ${email} -> ${res.status}`);
  const cookies = res.headers.getSetCookie().map((c: string) => c.split(";")[0]).join("; ");
  const tokenRes = await fetch(`${baseUrl}/api/auth/token`, {
    headers: { Cookie: cookies, Origin: "http://localhost:3000" },
  });
  return ((await tokenRes.json()) as any).token as string;
}

async function signUpUser(label: string): Promise<{ token: string; userId: string }> {
  const email = `qa.${label}.${randomBytes(4).toString("hex")}@example.com`;
  const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
      Referer: "http://localhost:3000/register",
    },
    body: JSON.stringify({ email, password: "password123", name: `QA ${label}` }),
  });
  const json: any = await res.json();
  assert.ok(res.status === 200 || res.status === 201, `sign-up ${label}: ${JSON.stringify(json)}`);
  fixture.userIds.push(json.user.id);
  return { token: await signIn(email, "password123"), userId: json.user.id };
}

function randomCode(): string {
  let code = "";
  for (let i = 0; i < 3; i += 1) code += String.fromCharCode(65 + randomInt(26));
  return code;
}

function dhakaDatePlus(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${p(date.getUTCMonth() + 1)}-${p(date.getUTCDate())}`;
}

async function makeBooking(
  user: { token: string },
  scheduleId: string,
  seatId: string,
) {
  const res = await api("/api/v1/bookings", {
    method: "POST",
    token: user.token,
    headers: { "Idempotency-Key": idemKey() },
    body: {
      scheduleId,
      fromIdx: 0,
      toIdx: 2,
      seats: [seatId],
      passengers: [
        { name: "QA Payer", age: 33, gender: "male", idType: "nid", idNumber: "1990012345671" },
      ],
      contact: { name: "QA Payer", email: "qa@example.com", phone: "+8801712345678" },
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  fixture.bookingIds.push(res.json.data.id);
  return res.json.data;
}

async function checkout(user: { token: string }, bookingId: string, key = idemKey()) {
  const res = await api("/api/payments/checkout", {
    method: "POST",
    token: user.token,
    headers: { "Idempotency-Key": key },
    body: { bookingId },
  });
  if (res.status === 200 && res.json?.data?.paymentId) {
    fixture.paymentIds.push(res.json.data.paymentId);
    fixture.transactionIds.push(res.json.data.transactionId);
  }
  return res;
}

async function ipn(form: Record<string, string>) {
  const res = await fetch(`${baseUrl}/api/payments/ipn`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
}

function validForm(tranId: string, valId: string, amount: string) {
  return {
    tran_id: tranId,
    val_id: valId,
    status: "VALID",
    amount,
    currency: "BDT",
    store_id: "testbox",
    bank_tran_id: `BANK-${tranId}`,
    card_type: "VISA",
  };
}

let schedule1 = "";
let scheduleSmall = "";
let schedule5 = "";
let general: string[] = [];

before(async () => {
  await startMockGateway();

  const dbModule: any = await import("../../src/config/db.ts");
  await dbModule.connectToMongoDB();
  db = dbModule.db;
  client = dbModule.client;
  const indexes: any = await import("../../src/db/indexes.ts");
  await indexes.ensureIndexes();

  const appModule: any = await import("../../src/app.ts");
  server = appModule.default.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  adminToken = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);

  for (const name of ["Qa Alpha", "Qa Bravo", "Qa Charlie"]) {
    let created = false;
    for (let attempt = 0; attempt < 8 && !created; attempt += 1) {
      const r = await api("/api/v1/admin/stations", {
        method: "POST",
        token: adminToken,
        body: { code: randomCode(), name, city: "Qa City" },
      });
      if (r.status === 201) {
        fixture.stations.push(r.json.data.id);
        created = true;
      }
    }
    assert.ok(created, `station ${name} created`);
  }

  const routeRes = await api("/api/v1/admin/routes", {
    method: "POST",
    token: adminToken,
    body: {
      name: "QA Payment Route",
      stops: fixture.stations.map((stationId, i) => ({
        stationId,
        sequence: i,
        distanceKm: `${i * 125}.00`,
        arrivalOffsetMin: i === 0 ? 0 : i === 2 ? 240 : 120,
        departureOffsetMin: i === 0 ? 0 : i === 2 ? 240 : 125,
      })),
    },
  });
  assert.equal(routeRes.status, 201, JSON.stringify(routeRes.json));
  fixture.routeId = routeRes.json.data.id;

  const trainRes = await api("/api/v1/admin/trains", {
    method: "POST",
    token: adminToken,
    body: { number: `QA${randomInt(100000, 999999)}`, name: "QA Payment Express", operator: "QA Railway" },
  });
  assert.equal(trainRes.status, 201, JSON.stringify(trainRes.json));
  fixture.trainId = trainRes.json.data.id;

  const coachG = await api(`/api/v1/admin/trains/${fixture.trainId}/coaches`, {
    method: "POST",
    token: adminToken,
    body: { code: "G1", class: "general", seatCount: 12, layout: { rows: 2, columns: 6, aisleAfter: 3 } },
  });
  assert.equal(coachG.status, 201, JSON.stringify(coachG.json));
  fixture.coaches.push(coachG.json.data.coach.id);
  general = coachG.json.data.seats.map((s: any) => s.id);
  fixture.generalSeats = general;

  const fares = { general: "300.00", sleeper: "500.00", ac: "800.00", business: "1200.00" };
  const smallFares = { general: "5.00", sleeper: "500.00", ac: "800.00", business: "1200.00" };
  async function makeSchedule(date: string, fareByClass: typeof fares) {
    const r = await api("/api/v1/admin/schedules", {
      method: "POST",
      token: adminToken,
      body: { trainId: fixture.trainId, routeId: fixture.routeId, date, departureTime: `${date}T00:00:00.000Z`, fareByClass },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    fixture.schedules.push(r.json.data.id);
    return r.json.data.id as string;
  }
  schedule1 = await makeSchedule(dhakaDatePlus(1), fares);
  scheduleSmall = await makeSchedule(dhakaDatePlus(3), smallFares);
  schedule5 = await makeSchedule(dhakaDatePlus(5), fares);
});

after(async () => {
  try {
    const scheduleIds = fixture.schedules.map((id) => new ObjectId(id));
    const payments = await db
      .collection("payments")
      .find({ bookingId: { $in: await db.collection("bookings").find({ scheduleId: { $in: scheduleIds } }, { projection: { _id: 1 } }).toArray().then((bs: any[]) => bs.map((b: any) => b._id)) } })
      .toArray()
      .catch(() => []);
    const paymentIds = [...new Set([...fixture.paymentIds, ...payments.map((p: any) => p._id.toString())])].map((id) => new ObjectId(id));
    const bookingDocs = await db.collection("bookings").find({ scheduleId: { $in: scheduleIds } }, { projection: { _id: 1 } }).toArray();
    const bookingIds = bookingDocs.map((b: any) => b._id.toString());
    await db.collection("refunds").deleteMany({ paymentId: { $in: paymentIds } });
    await db.collection("payment_events").deleteMany({
      $or: [{ paymentId: { $in: paymentIds } }, { transactionId: { $in: fixture.transactionIds } }],
    });
    await db.collection("outbox").deleteMany({
      $or: [
        { "payload.paymentId": { $in: paymentIds.map((id: ObjectId) => id.toString()) } },
        { "payload.bookingId": { $in: bookingIds } },
        { dedupeKey: { $in: paymentIds.map((id: ObjectId) => `refund:${id.toString()}`) } },
      ],
    });
    await db.collection("payments").deleteMany({ _id: { $in: paymentIds } });
    await db.collection("booking_events").deleteMany({ bookingId: { $in: bookingIds.map((id: string) => new ObjectId(id)) } });
    await db.collection("bookings").deleteMany({ scheduleId: { $in: scheduleIds } });
    await db.collection("booking_quotas").deleteMany({ scheduleId: { $in: scheduleIds } });
    await db.collection("seat_inventory").deleteMany({ scheduleId: { $in: scheduleIds } });
    await db.collection("schedules").deleteMany({ _id: { $in: scheduleIds } });
    for (const coachId of fixture.coaches) {
      await api(`/api/v1/admin/coaches/${coachId}`, { method: "DELETE", token: adminToken });
    }
    if (fixture.trainId) await api(`/api/v1/admin/trains/${fixture.trainId}`, { method: "DELETE", token: adminToken });
    if (fixture.routeId) await api(`/api/v1/admin/routes/${fixture.routeId}`, { method: "DELETE", token: adminToken });
    for (const stationId of fixture.stations) {
      await api(`/api/v1/admin/stations/${stationId}`, { method: "DELETE", token: adminToken });
    }
    for (const userId of fixture.userIds) {
      const uid = new ObjectId(userId);
      await db.collection("sessions").deleteMany({ userId: uid });
      await db.collection("accounts").deleteMany({ userId: uid });
      await db.collection("users").deleteOne({ _id: uid });
    }
    const entityIds = [...fixture.stations, ...fixture.coaches, fixture.trainId, fixture.routeId, ...fixture.schedules, ...bookingIds]
      .filter(Boolean)
      .map((id) => new ObjectId(id));
    if (entityIds.length) await db.collection("audit_logs").deleteMany({ entityId: { $in: entityIds } });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    await client.close();
  }
});

describe("checkout initiation (PAY-002..PAY-009)", () => {
  test("creates attempt 1 with tran_id = PNR; replay returns same session; key reuse conflicts", async () => {
    const user = await signUpUser("checkout");
    const booking = await makeBooking(user, schedule1, general[0]!);
    const key = idemKey();

    const first = await checkout(user, booking.id, key);
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal(first.json.data.transactionId, booking.pnr);
    assert.equal(first.json.data.attemptNumber, 1);
    assert.equal(first.json.data.status, "initiated");
    assert.ok(first.json.data.gatewayUrl.includes("127.0.0.1"));
    assert.equal(first.json.meta.idempotentReplay, false);

    const replay = await checkout(user, booking.id, key);
    assert.equal(replay.status, 200);
    assert.equal(replay.json.data.paymentId, first.json.data.paymentId);
    assert.equal(replay.json.meta.idempotentReplay, true);

    const reused = await checkout(user, new ObjectId().toString(), key);
    assert.equal(reused.status, 409);
    assert.equal(reused.json.error.code, "IDEMPOTENCY_KEY_REUSED");
  });

  test("a second checkout supersedes the active attempt with PNR-R2", async () => {
    const user = await signUpUser("retry-chain");
    const booking = await makeBooking(user, schedule1, general[1]!);
    const first = await checkout(user, booking.id);
    assert.equal(first.status, 200);
    const second = await checkout(user, booking.id);
    assert.equal(second.status, 200, JSON.stringify(second.json));
    assert.equal(second.json.data.transactionId, `${booking.pnr}-R2`);
    assert.equal(second.json.data.attemptNumber, 2);

    const firstDoc = await db.collection("payments").findOne({ _id: new ObjectId(first.json.data.paymentId) });
    assert.equal(firstDoc.active, false);
    assert.equal(firstDoc.status, "expired");
  });

  test("gateway FAILED rejects the session and frees the next attempt", async () => {
    const user = await signUpUser("gw-fail");
    const booking = await makeBooking(user, schedule1, general[2]!);
    sessionMode = "fail";
    const failed = await checkout(user, booking.id);
    assert.equal(failed.status, 502, JSON.stringify(failed.json));
    sessionMode = "success";

    const retry = await checkout(user, booking.id);
    assert.equal(retry.status, 200, JSON.stringify(retry.json));
    assert.equal(retry.json.data.attemptNumber, 2);
  });

  test("concurrent initiation is blocked by the lease", async () => {
    const user = await signUpUser("lease");
    const booking = await makeBooking(user, schedule1, general[3]!);
    sessionMode = "hang";
    const firstPromise = checkout(user, booking.id);
    await new Promise((r) => setTimeout(r, 500));
    const second = await checkout(user, booking.id);
    sessionMode = "success";
    const first = await firstPromise;
    assert.equal(second.status, 409, JSON.stringify(second.json));
    assert.equal(second.json.error.code, "PAYMENT_INITIATION_IN_PROGRESS");
    assert.equal(first.status, 504, JSON.stringify(first.json));
    assert.equal(first.json.error.code, "GATEWAY_TIMEOUT");
  });

  test("five failed attempts exhaust the booking; amount below minimum is refused", async () => {
    const user = await signUpUser("exhaust");
    const booking = await makeBooking(user, schedule1, general[4]!);
    sessionMode = "fail";
    for (let i = 0; i < 5; i += 1) {
      const res = await checkout(user, booking.id);
      assert.equal(res.status, 502, `attempt ${i + 1}: ${JSON.stringify(res.json)}`);
    }
    sessionMode = "success";
    const sixth = await checkout(user, booking.id);
    assert.equal(sixth.status, 409);
    assert.equal(sixth.json.error.code, "PAYMENT_ATTEMPTS_EXHAUSTED");

    const smallUser = await signUpUser("small-amount");
    const smallBooking = await makeBooking(smallUser, scheduleSmall, general[0]!);
    const small = await checkout(smallUser, smallBooking.id);
    assert.equal(small.status, 422);
    assert.equal(small.json.error.code, "AMOUNT_TOO_SMALL");
  });
});

describe("IPN processing and finalization (PAY-011..PAY-023)", () => {
  test("VALID IPN confirms booking + seats exactly once; duplicate IPN is a no-op", async () => {
    const user = await signUpUser("ipn-happy");
    const booking = await makeBooking(user, schedule1, general[5]!);
    const co = await checkout(user, booking.id);
    assert.equal(co.status, 200, JSON.stringify(co.json));
    const tranId = co.json.data.transactionId as string;
    const valId = mintValId(tranId);

    const first = await ipn(validForm(tranId, valId, "300.00"));
    assert.equal(first.status, 200, JSON.stringify(first.json));

    const detail = await api(`/api/v1/bookings/${booking.id}`, { token: user.token });
    assert.equal(detail.json.data.status, "confirmed");
    assert.equal(detail.json.data.paymentStatus, "paid");
    assert.equal(detail.json.data.ticketAvailable, true);

    const status = await api(`/api/payments/${co.json.data.paymentId}/status`, { token: user.token });
    assert.equal(status.status, 200, JSON.stringify(status.json));
    assert.equal(status.json.data.payment.status, "success");
    assert.equal(status.json.data.nextAction, "none");
    assert.equal(status.json.data.gateway.gatewayUrl, null);

    const duplicate = await ipn(validForm(tranId, valId, "300.00"));
    assert.equal(duplicate.status, 200);
    const confirmedEvents = await db.collection("payment_events").countDocuments({
      dedupeKey: `payment:${co.json.data.paymentId}:confirmed`,
    });
    assert.equal(confirmedEvents, 1);
    const successCount = await db.collection("payments").countDocuments({
      bookingId: new ObjectId(booking.id),
      status: "success",
    });
    assert.equal(successCount, 1);
  });

  test("FAILED IPN terminates the attempt but keeps the booking held for retry", async () => {
    const user = await signUpUser("ipn-failed");
    const booking = await makeBooking(user, schedule1, general[6]!);
    const co = await checkout(user, booking.id);
    const tranId = co.json.data.transactionId as string;

    const res = await ipn({ tran_id: tranId, status: "FAILED", amount: "300.00", currency: "BDT", store_id: "testbox" });
    assert.equal(res.status, 200);
    const payment = await db.collection("payments").findOne({ _id: new ObjectId(co.json.data.paymentId) });
    assert.equal(payment.status, "failed");
    const detail = await api(`/api/v1/bookings/${booking.id}`, { token: user.token });
    assert.equal(detail.json.data.status, "held");

    const retry = await checkout(user, booking.id);
    assert.equal(retry.status, 200, JSON.stringify(retry.json));
    assert.equal(retry.json.data.attemptNumber, 2);
  });

  test("unknown tran_id, wrong store, and JSON bodies are rejected without state change", async () => {
    const user = await signUpUser("ipn-guards");
    const unknown = await ipn({
      tran_id: "UNKNOWN1",
      val_id: "VAL-UNKNOWN1",
      status: "VALID",
      amount: "300.00",
      currency: "BDT",
      store_id: "testbox",
    });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.json.error.code, "UNKNOWN_TRANSACTION");

    const booking = await makeBooking(user, schedule1, general[7]!);
    const co = await checkout(user, booking.id);
    const tranId = co.json.data.transactionId as string;
    const wrongStore = await ipn({ ...validForm(tranId, mintValId(tranId), "300.00"), store_id: "other-store" });
    assert.equal(wrongStore.status, 400);
    assert.equal(wrongStore.json.error.code, "INVALID_STORE");
    const payment = await db.collection("payments").findOne({ _id: new ObjectId(co.json.data.paymentId) });
    assert.equal(payment.status, "initiated");

    const jsonRes = await fetch(`${baseUrl}/api/payments/ipn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tran_id: tranId }),
    });
    assert.equal(jsonRes.status, 415);
  });

  test("validation outage returns 503 with no state change; the retry then confirms", async () => {
    const user = await signUpUser("ipn-outage");
    const booking = await makeBooking(user, schedule1, general[8]!);
    const co = await checkout(user, booking.id);
    const tranId = co.json.data.transactionId as string;
    const valId = mintValId(tranId);

    validationMode = "down";
    const down = await ipn(validForm(tranId, valId, "300.00"));
    assert.equal(down.status, 503, JSON.stringify(down.json));
    assert.equal(down.json.error.code, "VALIDATION_UNAVAILABLE");
    const paymentAfterDown = await db.collection("payments").findOne({ _id: new ObjectId(co.json.data.paymentId) });
    assert.equal(paymentAfterDown.ipnState, "error");
    assert.notEqual(paymentAfterDown.status, "success");
    validationMode = "ok";

    const retry = await ipn(validForm(tranId, valId, "300.00"));
    assert.equal(retry.status, 200, JSON.stringify(retry.json));
    const detail = await api(`/api/v1/bookings/${booking.id}`, { token: user.token });
    assert.equal(detail.json.data.status, "confirmed");
  });

  test("amount mismatch marks the attempt, queues a refund, and keeps the booking held", async () => {
    const user = await signUpUser("ipn-mismatch");
    const booking = await makeBooking(user, schedule1, general[9]!);
    const co = await checkout(user, booking.id);
    const tranId = co.json.data.transactionId as string;
    const valId = mintValId(tranId);
    mockValidations.set(valId, {
      ...(mockValidations.get(valId) as object),
      amount: "301.00",
    });

    const res = await ipn(validForm(tranId, valId, "301.00"));
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const payment = await db.collection("payments").findOne({ _id: new ObjectId(co.json.data.paymentId) });
    assert.equal(payment.status, "amount_mismatch");
    assert.equal(payment.fundsCaptured, true);
    assert.equal(payment.refundStatus, "pending");
    const refund = await db.collection("refunds").findOne({ paymentId: payment._id });
    assert.ok(refund, "refund obligation recorded");
    assert.equal(refund.reason, "amount_mismatch");
    assert.equal(refund.refundTranId, `RF-${booking.pnr}-1`);
    const detail = await api(`/api/v1/bookings/${booking.id}`, { token: user.token });
    assert.equal(detail.json.data.status, "held");
  });

  test("VALID payment after hold expiry becomes paid_after_expiry with refund, never confirmed", async () => {
    const user = await signUpUser("ipn-late");
    const booking = await makeBooking(user, schedule1, general[10]!);
    const co = await checkout(user, booking.id);
    const tranId = co.json.data.transactionId as string;
    const valId = mintValId(tranId);
    const past = new Date(Date.now() - 60_000);
    await db.collection("bookings").updateOne(
      { _id: new ObjectId(booking.id) },
      { $set: { holdExpiresAt: past } },
    );
    await db.collection("seat_inventory").updateOne(
      { scheduleId: new ObjectId(schedule1), seatId: new ObjectId(general[10]) },
      { $set: { "intervals.$[elem].heldUntil": past } },
      { arrayFilters: [{ "elem.bookingId": new ObjectId(booking.id) }] },
    );

    const res = await ipn(validForm(tranId, valId, "300.00"));
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const payment = await db.collection("payments").findOne({ _id: new ObjectId(co.json.data.paymentId) });
    assert.equal(payment.status, "paid_after_expiry");
    const refund = await db.collection("refunds").findOne({ paymentId: payment._id });
    assert.ok(refund);
    assert.equal(refund.reason, "paid_after_expiry");
    const detail = await api(`/api/v1/bookings/${booking.id}`, { token: user.token });
    assert.equal(detail.json.data.status, "expired");
  });

  test("a second paid attempt after confirmation becomes duplicate_success with refund", async () => {
    const user = await signUpUser("ipn-duplicate");
    const booking = await makeBooking(user, schedule1, general[11]!);
    const first = await checkout(user, booking.id);
    const second = await checkout(user, booking.id);
    assert.equal(second.status, 200, JSON.stringify(second.json));
    const tran1 = first.json.data.transactionId as string;
    const tran2 = second.json.data.transactionId as string;

    const paySecond = await ipn(validForm(tran2, mintValId(tran2), "300.00"));
    assert.equal(paySecond.status, 200, JSON.stringify(paySecond.json));
    const lateFirst = await ipn(validForm(tran1, mintValId(tran1), "300.00"));
    assert.equal(lateFirst.status, 200, JSON.stringify(lateFirst.json));

    const firstPayment = await db.collection("payments").findOne({ _id: new ObjectId(first.json.data.paymentId) });
    assert.equal(firstPayment.status, "duplicate_success");
    const refund = await db.collection("refunds").findOne({ paymentId: firstPayment._id });
    assert.ok(refund);
    assert.equal(refund.reason, "duplicate_payment");
    const successCount = await db.collection("payments").countDocuments({
      bookingId: new ObjectId(booking.id),
      status: "success",
    });
    assert.equal(successCount, 1);
  });
});

describe("reconciliation (PAY-018)", () => {
  test("query-path reconcile confirms, then reports already_confirmed", async () => {
    const user = await signUpUser("reconcile");
    const booking = await makeBooking(user, schedule5, general[0]!);
    const co = await checkout(user, booking.id);
    assert.equal(co.status, 200, JSON.stringify(co.json));
    queryFound = true;

    const first = await api(`/api/v1/bookings/${booking.id}/reconcile-payment`, {
      method: "POST",
      token: user.token,
      body: {},
    });
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal(first.json.data.outcome, "confirmed");

    const second = await api(`/api/v1/bookings/${booking.id}/reconcile-payment`, {
      method: "POST",
      token: user.token,
      body: {},
    });
    assert.equal(second.status, 200, JSON.stringify(second.json));
    assert.equal(second.json.data.outcome, "already_confirmed");
  });

  test("reconcile is rate-limited to 3 per minute per booking", async () => {
    const user = await signUpUser("reconcile-limit");
    const booking = await makeBooking(user, schedule5, general[1]!);
    queryFound = false;
    for (let i = 0; i < 3; i += 1) {
      const res = await api(`/api/v1/bookings/${booking.id}/reconcile-payment`, {
        method: "POST",
        token: user.token,
        body: {},
      });
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.data.outcome, "not_found");
    }
    const fourth = await api(`/api/v1/bookings/${booking.id}/reconcile-payment`, {
      method: "POST",
      token: user.token,
      body: {},
    });
    assert.equal(fourth.status, 429);
    assert.equal(fourth.json.error.code, "RATE_LIMITED");
    queryFound = true;
  });
});
