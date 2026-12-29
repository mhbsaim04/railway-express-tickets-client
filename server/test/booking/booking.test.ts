/**
 * Booking concurrency + expiry/quota regression suite (BOOK-013, BOOK-014).
 *
 * Runs the real Express app in-process on an ephemeral port against the
 * configured MongoDB (replica set required for transactions). Fixtures use
 * unique codes per run and are removed in `after()`.
 *
 * Run: npm test   (from server/)
 *
 * Admin credentials come from ADMIN_EMAIL / ADMIN_PASSWORD in server/.env
 * (falling back to the local dev seed account).
 */
import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { ObjectId } from "mongodb";

// Must be set before src/config/env.ts is imported (dynamic imports below).
process.env.CRON_SECRET = process.env.CRON_SECRET || "test-cron-secret-0123456789";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "mhsaim@outlook.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin098";

let baseUrl = "";
let server: any;
let adminToken = "";
let db: any;
let client: any;
let confirmBookingSeats: any;
let withTransaction: any;
let sweepExpiredHolds: any;

const fixture = {
  stations: [] as string[],
  routeId: "",
  trainId: "",
  coaches: [] as string[],
  generalSeats: [] as string[],
  sleeperSeats: [] as string[],
  schedules: [] as string[],
  userIds: [] as string[],
  bookingIds: [] as string[],
};

let keySeq = 0;
function idemKey(): string {
  keySeq += 1;
  return `test-key-${keySeq}-${randomBytes(4).toString("hex")}`;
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
  const tokenJson: any = await tokenRes.json();
  return tokenJson.token as string;
}

async function signUpUser(label: string): Promise<{ token: string; userId: string }> {
  const suffix = randomBytes(4).toString("hex");
  const email = `qa.${label}.${suffix}@example.com`;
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
  const userId = json.user.id as string;
  fixture.userIds.push(userId);
  return { token: await signIn(email, "password123"), userId };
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

const DATE1 = dhakaDatePlus(1);
const DATE3 = dhakaDatePlus(3);
const CONTACT = { name: "QA Contact", email: "qa@example.com", phone: "+8801712345678" };

function bookingBody(scheduleId: string, seats: string[], fromIdx: number, toIdx: number, names: string[]) {
  return {
    scheduleId,
    fromIdx,
    toIdx,
    seats,
    passengers: names.map((name, i) => ({
      name,
      age: 30 + i,
      gender: "male",
      idType: "nid",
      idNumber: `199001234567${i}`,
    })),
    contact: CONTACT,
  };
}

async function book(
  user: { token: string },
  scheduleId: string,
  seats: string[],
  fromIdx: number,
  toIdx: number,
  names: string[],
) {
  const res = await api("/api/v1/bookings", {
    method: "POST",
    token: user.token,
    headers: { "Idempotency-Key": idemKey() },
    body: bookingBody(scheduleId, seats, fromIdx, toIdx, names),
  });
  if (res.status === 201) fixture.bookingIds.push(res.json.data.id);
  return res;
}

/** Mirrors the future payment finalization (PAY-017) around the confirm primitive. */
async function confirmBookingViaPrimitive(scheduleId: string, bookingId: string, userId: string) {
  const paymentId = new ObjectId();
  return withTransaction(async (session: any) => {
    const ok = await confirmBookingSeats({
      scheduleId: new ObjectId(scheduleId),
      bookingId: new ObjectId(bookingId),
      paymentId,
      expectedSeats: 1,
      now: new Date(),
      session,
    });
    assert.equal(ok, true, "confirmBookingSeats should succeed for a live hold");
    await db.collection("bookings").updateOne(
      { _id: new ObjectId(bookingId) },
      {
        $set: {
          status: "confirmed",
          paymentStatus: "paid",
          confirmedAt: new Date(),
          paidAt: new Date(),
          successfulPaymentId: paymentId,
          activePaymentId: paymentId,
          updatedAt: new Date(),
        },
        $inc: { version: 1 },
      },
      { session },
    );
    await db.collection("booking_quotas").updateOne(
      { userId: new ObjectId(userId), scheduleId: new ObjectId(scheduleId) },
      { $inc: { heldCount: -1, confirmedCount: 1, version: 1 } },
      { session },
    );
    return ok;
  });
}

async function backdateHold(bookingId: string, scheduleId: string, seatId: string) {
  const past = new Date(Date.now() - 60_000);
  await db.collection("bookings").updateOne(
    { _id: new ObjectId(bookingId) },
    { $set: { holdExpiresAt: past } },
  );
  await db.collection("seat_inventory").updateOne(
    { scheduleId: new ObjectId(scheduleId), seatId: new ObjectId(seatId) },
    { $set: { "intervals.$[elem].heldUntil": past } },
    { arrayFilters: [{ "elem.bookingId": new ObjectId(bookingId) }] },
  );
}

async function seatStatus(scheduleId: string, seatId: string, fromIdx: number, toIdx: number, token: string) {
  const res = await api(`/api/v1/schedules/${scheduleId}/seats?fromIdx=${fromIdx}&toIdx=${toIdx}`, { token });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const seat = res.json.data.coaches.flatMap((c: any) => c.seats).find((s: any) => s.id === seatId);
  return seat?.status as string;
}

let schedule1 = "";
let schedule3 = "";
let general: string[] = [];
let sleeper: string[] = [];

before(async () => {
  const dbModule: any = await import("../../src/config/db.ts");
  await dbModule.connectToMongoDB();
  db = dbModule.db;
  client = dbModule.client;
  const indexes: any = await import("../../src/db/indexes.ts");
  await indexes.ensureIndexes();
  const inventory: any = await import("../../src/modules/booking/inventory.service.ts");
  confirmBookingSeats = inventory.confirmBookingSeats;
  const tx: any = await import("../../src/db/transaction.ts");
  withTransaction = tx.withTransaction;
  const expiry: any = await import("../../src/modules/booking/expiry.service.ts");
  sweepExpiredHolds = expiry.sweepExpiredHolds;

  const appModule: any = await import("../../src/app.ts");
  server = appModule.default.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  adminToken = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);

  // Stations with collision retry.
  for (const name of ["Qa Alpha", "Qa Bravo", "Qa Charlie", "Qa Delta"]) {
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
      name: "QA Suite Route",
      stops: fixture.stations.map((stationId, i) => ({
        stationId,
        sequence: i,
        distanceKm: `${i * 100}.00`,
        arrivalOffsetMin: i === 0 ? 0 : i * 100,
        departureOffsetMin: i === 0 ? 0 : i === 3 ? 300 : i * 100 + 5,
      })),
    },
  });
  assert.equal(routeRes.status, 201, JSON.stringify(routeRes.json));
  fixture.routeId = routeRes.json.data.id;

  const trainRes = await api("/api/v1/admin/trains", {
    method: "POST",
    token: adminToken,
    body: { number: `QA${randomInt(100000, 999999)}`, name: "QA Suite Express", operator: "QA Railway" },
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

  const coachS = await api(`/api/v1/admin/trains/${fixture.trainId}/coaches`, {
    method: "POST",
    token: adminToken,
    body: { code: "S1", class: "sleeper", seatCount: 8, layout: { rows: 2, columns: 4, aisleAfter: 2 } },
  });
  assert.equal(coachS.status, 201, JSON.stringify(coachS.json));
  fixture.coaches.push(coachS.json.data.coach.id);
  sleeper = coachS.json.data.seats.map((s: any) => s.id);
  fixture.sleeperSeats = sleeper;

  const fares = { general: "300.00", sleeper: "500.00", ac: "800.00", business: "1200.00" };
  async function makeSchedule(date: string) {
    const r = await api("/api/v1/admin/schedules", {
      method: "POST",
      token: adminToken,
      body: { trainId: fixture.trainId, routeId: fixture.routeId, date, departureTime: `${date}T00:00:00.000Z`, fareByClass: fares },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    fixture.schedules.push(r.json.data.id);
    return r.json.data.id as string;
  }
  schedule1 = await makeSchedule(DATE1);
  schedule3 = await makeSchedule(DATE3);
});

after(async () => {
  try {
    const scheduleIds = fixture.schedules.map((id) => new ObjectId(id));
    const foundBookings = scheduleIds.length
      ? await db.collection("bookings").find({ scheduleId: { $in: scheduleIds } }, { projection: { _id: 1 } }).toArray()
      : [];
    const bookingIds = [...new Set([...fixture.bookingIds, ...foundBookings.map((b: any) => b._id.toString())])].map((id) => new ObjectId(id));
    await db.collection("booking_events").deleteMany({ bookingId: { $in: bookingIds } });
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
    const entityIds = [...fixture.stations, ...fixture.coaches, fixture.trainId, fixture.routeId, ...fixture.schedules]
      .filter(Boolean)
      .map((id) => new ObjectId(id));
    if (entityIds.length) await db.collection("audit_logs").deleteMany({ entityId: { $in: entityIds } });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await client.close();
  }
});

describe("seat-allocation concurrency (BOOK-013)", () => {
  test("case 1: simultaneous holds on same seat/segment produce exactly one winner", async () => {
    const u1 = await signUpUser("race-a");
    const u2 = await signUpUser("race-b");
    const [r1, r2] = await Promise.all([
      book(u1, schedule1, [general[0]!], 0, 1, ["Racer One"]),
      book(u2, schedule1, [general[0]!], 0, 1, ["Racer Two"]),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    assert.equal(loser.json.error.code, "SEAT_UNAVAILABLE");
  });

  test("case 2: adjacent segments on the same seat both succeed", async () => {
    const u1 = await signUpUser("adj-a");
    const u2 = await signUpUser("adj-b");
    const first = await book(u1, schedule1, [general[1]!], 0, 1, ["Adjacent One"]);
    const second = await book(u2, schedule1, [general[1]!], 1, 2, ["Adjacent Two"]);
    assert.equal(first.status, 201, JSON.stringify(first.json));
    assert.equal(second.status, 201, JSON.stringify(second.json));
  });

  test("case 3: disjoint segments with a gap both succeed; overlapping segment fails", async () => {
    const u1 = await signUpUser("disj-a");
    const u2 = await signUpUser("disj-b");
    const u3 = await signUpUser("disj-c");
    const first = await book(u1, schedule1, [general[2]!], 0, 1, ["Disjoint One"]);
    const second = await book(u2, schedule1, [general[2]!], 2, 3, ["Disjoint Two"]);
    assert.equal(first.status, 201, JSON.stringify(first.json));
    assert.equal(second.status, 201, JSON.stringify(second.json));
    const overlap = await book(u3, schedule1, [general[2]!], 0, 3, ["Overlapper"]);
    assert.equal(overlap.status, 409);
    assert.equal(overlap.json.error.code, "SEAT_UNAVAILABLE");
  });

  test("case 7: concurrent holds on different seats both succeed", async () => {
    const u1 = await signUpUser("diff-a");
    const u2 = await signUpUser("diff-b");
    const [r1, r2] = await Promise.all([
      book(u1, schedule1, [general[4]!], 0, 1, ["Different One"]),
      book(u2, schedule1, [general[5]!], 0, 1, ["Different Two"]),
    ]);
    assert.equal(r1.status, 201, JSON.stringify(r1.json));
    assert.equal(r2.status, 201, JSON.stringify(r2.json));
  });

  test("multi-seat conflict rolls back every seat in the request", async () => {
    const u1 = await signUpUser("rollback");
    // general[0] is held segment 0-1 by the race winner; general[6] is free.
    const res = await book(u1, schedule1, [general[6]!], 0, 1, ["Rollback One"]);
    assert.equal(res.status, 201);
    const u2 = await signUpUser("rollback-b");
    const failed = await book(u2, schedule1, [general[7]!, general[0]!], 0, 1, ["Rollback Two", "Rollback Three"]);
    assert.equal(failed.status, 409);
    assert.equal(failed.json.error.code, "SEAT_UNAVAILABLE");
    assert.equal(await seatStatus(schedule1, general[7]!, 0, 1, u2.token), "available");
  });

  test("case 5: payment confirmation after hold expiry is rejected", async () => {
    const u1 = await signUpUser("late-confirm");
    const created = await book(u1, schedule1, [general[8]!], 0, 1, ["Late Confirm"]);
    assert.equal(created.status, 201);
    const bookingId = created.json.data.id as string;
    await backdateHold(bookingId, schedule1, general[8]!);
    const confirmed = await withTransaction(async (session: any) =>
      confirmBookingSeats({
        scheduleId: new ObjectId(schedule1),
        bookingId: new ObjectId(bookingId),
        paymentId: new ObjectId(),
        expectedSeats: 1,
        now: new Date(),
        session,
      }),
    );
    assert.equal(confirmed, false);
  });

  test("case 6 analog: duplicate confirmation is a no-op (no double effect)", async () => {
    const u1 = await signUpUser("dup-confirm");
    const created = await book(u1, schedule1, [general[9]!], 0, 1, ["Dup Confirm"]);
    assert.equal(created.status, 201);
    const bookingId = created.json.data.id as string;
    await confirmBookingViaPrimitive(schedule1, bookingId, u1.userId);
    const second = await withTransaction(async (session: any) =>
      confirmBookingSeats({
        scheduleId: new ObjectId(schedule1),
        bookingId: new ObjectId(bookingId),
        paymentId: new ObjectId(),
        expectedSeats: 1,
        now: new Date(),
        session,
      }),
    );
    assert.equal(second, false, "re-confirming must not match again");
    const doc = await db.collection("seat_inventory").findOne({
      scheduleId: new ObjectId(schedule1),
      seatId: new ObjectId(general[9]),
    });
    const confirmedIntervals = doc.intervals.filter((i: any) => i.status === "confirmed");
    assert.equal(confirmedIntervals.length, 1);
    assert.ok(confirmedIntervals[0].paymentId);
    assert.equal(confirmedIntervals[0].heldUntil, null);
  });
});

describe("expiry and quotas (BOOK-014)", () => {
  test("lazy expiry frees the seat and returns quota without any sweeper run", async () => {
    const u1 = await signUpUser("lazy");
    const created = await book(u1, schedule1, [general[10]!], 0, 1, ["Lazy Expiry"]);
    assert.equal(created.status, 201);
    const bookingId = created.json.data.id as string;
    await backdateHold(bookingId, schedule1, general[10]!);

    assert.equal(await seatStatus(schedule1, general[10]!, 0, 1, u1.token), "available");

    const detail = await api(`/api/v1/bookings/${bookingId}`, { token: u1.token });
    assert.equal(detail.json.data.status, "expired");
    const quota = await db.collection("booking_quotas").findOne({
      userId: new ObjectId(u1.userId),
      scheduleId: new ObjectId(schedule1),
    });
    assert.equal(quota.heldCount, 0);
  });

  test("sweeper expires due holds once; a second sweep is a no-op", async () => {
    const u1 = await signUpUser("sweep");
    const created = await book(u1, schedule1, [general[11]!], 0, 1, ["Sweep Me"]);
    assert.equal(created.status, 201);
    const bookingId = created.json.data.id as string;
    await backdateHold(bookingId, schedule1, general[11]!);

    const first = await sweepExpiredHolds(100);
    assert.ok(first.expired >= 1, JSON.stringify(first));
    const booking = await db.collection("bookings").findOne({ _id: new ObjectId(bookingId) });
    assert.equal(booking.status, "expired");
    const second = await sweepExpiredHolds(100);
    assert.equal(second.expired, 0);

    const quota = await db.collection("booking_quotas").findOne({
      userId: new ObjectId(u1.userId),
      scheduleId: new ObjectId(schedule1),
    });
    assert.equal(quota.heldCount, 0);
  });

  test("BR13: a second live hold is rejected; after release booking works again", async () => {
    const u1 = await signUpUser("one-hold");
    const first = await book(u1, schedule1, [sleeper[0]!], 0, 1, ["One Hold"]);
    assert.equal(first.status, 201);
    const second = await book(u1, schedule1, [sleeper[1]!], 0, 1, ["Second Hold"]);
    assert.equal(second.status, 409);
    assert.equal(second.json.error.code, "ACTIVE_HOLD_EXISTS");

    const released = await api(`/api/v1/bookings/${first.json.data.id}/hold`, {
      method: "DELETE",
      token: u1.token,
    });
    assert.equal(released.status, 200);
    const third = await book(u1, schedule1, [sleeper[1]!], 0, 1, ["After Release"]);
    assert.equal(third.status, 201, JSON.stringify(third.json));
  });

  test("BR14: two bookings per schedule allowed, third blocked until quota frees", async () => {
    const u1 = await signUpUser("quota");
    const b1 = await book(u1, schedule1, [sleeper[2]!], 0, 1, ["Quota One"]);
    assert.equal(b1.status, 201);
    await confirmBookingViaPrimitive(schedule1, b1.json.data.id, u1.userId);

    const b2 = await book(u1, schedule1, [sleeper[3]!], 0, 1, ["Quota Two"]);
    assert.equal(b2.status, 201, JSON.stringify(b2.json));
    await confirmBookingViaPrimitive(schedule1, b2.json.data.id, u1.userId);

    const b3 = await book(u1, schedule1, [sleeper[4]!], 0, 1, ["Quota Three"]);
    assert.equal(b3.status, 409);
    assert.equal(b3.json.error.code, "BOOKING_LIMIT_REACHED");
  });

  test("schedule cancellation fans out to held and confirmed bookings (BE-019)", async () => {
    const u1 = await signUpUser("fanout-held");
    const u2 = await signUpUser("fanout-confirmed");
    const held = await book(u1, schedule3, [general[0]!], 0, 1, ["Fanout Held"]);
    assert.equal(held.status, 201, JSON.stringify(held.json));
    const confirmed = await book(u2, schedule3, [general[1]!], 0, 1, ["Fanout Confirmed"]);
    assert.equal(confirmed.status, 201);
    await confirmBookingViaPrimitive(schedule3, confirmed.json.data.id, u2.userId);

    const cancelled = await api(`/api/v1/admin/schedules/${schedule3}/cancel`, {
      method: "POST",
      token: adminToken,
      body: { reason: "QA fanout test" },
    });
    assert.equal(cancelled.status, 202, JSON.stringify(cancelled.json));
    assert.equal(cancelled.json.data.heldBookings, 1);
    assert.equal(cancelled.json.data.confirmedBookings, 1);
    assert.equal(cancelled.json.data.refundsQueued, 1);

    const heldDetail = await api(`/api/v1/bookings/${held.json.data.id}`, { token: u1.token });
    assert.equal(heldDetail.json.data.status, "cancelled");
    const confirmedDetail = await api(`/api/v1/bookings/${confirmed.json.data.id}`, { token: u2.token });
    assert.equal(confirmedDetail.json.data.status, "cancelled");
    assert.equal(confirmedDetail.json.data.paymentStatus, "refund_pending");
    assert.equal(confirmedDetail.json.data.cancellation.refundPolicy, "schedule_cancelled");
  });

  test("admin booking queries filter and expose events; override writes an audit row (ADM-005/006)", async () => {
    const u1 = await signUpUser("admin-lookup");
    const created = await book(u1, schedule1, [sleeper[5]!], 0, 1, ["Admin Lookup"]);
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const bookingId = created.json.data.id as string;
    const pnr = created.json.data.pnr as string;

    const list = await api(`/api/v1/admin/bookings?pnr=${pnr}`, { token: adminToken });
    assert.equal(list.status, 200, JSON.stringify(list.json));
    assert.equal(list.json.meta.total, 1);
    assert.equal(list.json.data[0].passengerCount, 1);
    assert.ok(list.json.data[0].seatNumbers[0].includes("S1"));

    const detail = await api(`/api/v1/admin/bookings/${bookingId}`, { token: adminToken });
    assert.equal(detail.status, 200, JSON.stringify(detail.json));
    assert.ok(detail.json.data.events.some((e: any) => e.type === "created"));

    const noOverride = await api(`/api/v1/bookings/${bookingId}/cancel`, {
      method: "POST",
      token: adminToken,
      body: { reason: "QA admin override" },
    });
    assert.equal(noOverride.status, 403);

    const overridden = await api(`/api/v1/bookings/${bookingId}/cancel`, {
      method: "POST",
      token: adminToken,
      body: { reason: "QA admin override", override: true },
    });
    assert.equal(overridden.status, 200, JSON.stringify(overridden.json));

    const audit = await db.collection("audit_logs").findOne({
      entityId: new ObjectId(bookingId),
      action: "booking.override",
    });
    assert.ok(audit, "admin override must write an audit_logs row");
    assert.equal(audit.reason, "QA admin override");
  });
});
