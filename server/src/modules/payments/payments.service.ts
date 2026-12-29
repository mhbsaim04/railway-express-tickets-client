import { Decimal128, ObjectId, type ClientSession } from "mongodb";
import { withTransaction } from "../../db/transaction.ts";
import { env } from "../../config/env.ts";
import type { AuthContext } from "../../auth/verify.ts";
import { normalizeRole } from "../../auth/roles.ts";
import { db } from "../../config/db.ts";
import { AppError } from "../../lib/errors.ts";
import { decimal128ToMinor, minorToDecimal } from "../../lib/money.ts";
import { notFound, tryParseObjectId } from "../../lib/validation.ts";
import { logger } from "../../lib/logger.ts";
import { trainsCollection, routesCollection } from "../catalog/types.ts";
import { schedulesCollection } from "../schedules/types.ts";
import { bookingsCollection, type BookingDoc } from "../booking/types.ts";
import { loadVisibleBooking } from "../booking/bookings.service.ts";
import { recordBookingEvent } from "../booking/events.service.ts";
import { moveHeldToConfirmed } from "../booking/quotas.service.ts";
import { expireBookingIfDue } from "../booking/expiry.service.ts";
import { confirmBookingSeats } from "../booking/inventory.service.ts";
import {
  paymentsCollection,
  paymentEventsCollection,
  serializePayment,
  type PaymentDoc,
  type PaymentEventType,
} from "./types.ts";
import { createRefundObligation } from "./refunds.service.ts";
import { enqueueOutbox } from "./outbox.service.ts";
import {
  createSession,
  getSslcommerzConfig,
  queryTransaction,
  validateTransaction,
  GatewayRejectedError,
  GatewayUnavailableError,
  ValidationUnavailableError,
  type NormalizedValidation,
} from "./sslcommerz/client.ts";

const INITIATION_LEASE_MS = 30_000;
const GATEWAY_SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MIN_AMOUNT_PAISE = BigInt(1000); // 10.00 BDT
const MAX_AMOUNT_PAISE = BigInt(50_000_000); // 500000.00 BDT

const usersCollection = db.collection("users");

function ownerObjectId(ctx: AuthContext): ObjectId {
  const id = tryParseObjectId(ctx.userId);
  if (!id) throw new AppError("UNAUTHENTICATED", "Authentication is required.");
  return id;
}

async function assertDbAdmin(ctx: AuthContext): Promise<void> {
  const user = await usersCollection.findOne(
    { _id: ownerObjectId(ctx) },
    { projection: { role: 1 } },
  );
  if (!user || normalizeRole((user as { role?: unknown }).role) !== "admin") {
    throw new AppError(
      "ROLE_CHANGED",
      "Your admin role is no longer active. Sign in again.",
    );
  }
}

async function reloadBooking(id: ObjectId): Promise<BookingDoc> {
  const doc = await bookingsCollection.findOne({ _id: id });
  if (!doc) throw notFound("Booking not found.");
  return doc;
}

async function expireIfDue(booking: BookingDoc): Promise<BookingDoc> {
  if (booking.status !== "held") return booking;
  const expired = await expireBookingIfDue(booking._id, new Date(), { type: "system" });
  return expired ? reloadBooking(booking._id) : booking;
}

function callbackUrl(kind: "success" | "fail" | "cancel", bookingId: ObjectId): string {
  const configured =
    kind === "success"
      ? env.sslcommerzSuccessUrl
      : kind === "fail"
        ? env.sslcommerzFailUrl
        : env.sslcommerzCancelUrl;
  const base = configured ?? `${env.appOrigin}/payment/${kind}`;
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}bookingId=${bookingId.toString()}`;
}

function ipnUrl(): string {
  return env.sslcommerzIpnUrl ?? `${env.jwksOrigin}/api/payments/ipn`;
}

// ---------------------------------------------------------------------------
// Checkout initiation (PAY-003..PAY-009)
// ---------------------------------------------------------------------------

export interface CheckoutDto {
  paymentId: string;
  bookingId: string;
  pnr: string;
  transactionId: string;
  attemptNumber: number;
  provider: string;
  mode: string;
  status: string;
  amount: string;
  currency: string;
  gatewayUrl: string | null;
  sessionKey: string | null;
  gatewaySessionExpiresAt: string | null;
  holdExpiresAt: string | null;
}

function serializeCheckout(payment: PaymentDoc, booking: BookingDoc): CheckoutDto {
  const initiated = payment.status === "initiated";
  return {
    paymentId: payment._id.toString(),
    bookingId: payment.bookingId.toString(),
    pnr: payment.pnr,
    transactionId: payment.transactionId,
    attemptNumber: payment.attemptNumber,
    provider: payment.provider,
    mode: payment.mode,
    status: payment.status,
    amount: minorToDecimal(decimal128ToMinor(payment.amount)),
    currency: payment.currency,
    gatewayUrl: initiated ? payment.gatewayUrl : null,
    sessionKey: initiated ? payment.sessionKey : null,
    gatewaySessionExpiresAt: payment.gatewaySessionExpiresAt
      ? payment.gatewaySessionExpiresAt.toISOString()
      : null,
    holdExpiresAt: booking.holdExpiresAt ? booking.holdExpiresAt.toISOString() : null,
  };
}

export interface CreateCheckoutResult {
  checkout: CheckoutDto;
  replay: boolean;
}

export async function createCheckout(
  ctx: AuthContext,
  bookingIdRaw: string,
  idempotencyKey: string,
  payloadHash: string,
): Promise<CreateCheckoutResult> {
  const userId = ownerObjectId(ctx);
  const config = getSslcommerzConfig();

  // Idempotent replay (same user + key): return the stored session.
  const prior = await paymentsCollection.findOne({ userId, idempotencyKey });
  if (prior) {
    if (prior.idempotencyPayloadHash !== payloadHash) {
      throw new AppError(
        "IDEMPOTENCY_KEY_REUSED",
        "This Idempotency-Key was already used with a different booking payload.",
      );
    }
    const booking = await reloadBooking(prior.bookingId);
    if (
      prior.status === "initiating" &&
      prior.leaseUntil &&
      new Date(prior.leaseUntil).getTime() > Date.now()
    ) {
      throw new AppError(
        "PAYMENT_INITIATION_IN_PROGRESS",
        "A payment session is already being created for this booking.",
      );
    }
    return { checkout: serializeCheckout(prior, booking), replay: true };
  }

  const bookingId = tryParseObjectId(bookingIdRaw);
  if (!bookingId) {
    throw new AppError("BOOKING_NOT_FOUND", "Booking not found.", [
      { path: "bookingId", code: "not_found", message: "Booking does not exist." },
    ]);
  }
  let booking = await bookingsCollection.findOne({ _id: bookingId });
  if (!booking || booking.userId.toString() !== userId.toString()) {
    throw new AppError("BOOKING_NOT_FOUND", "Booking not found.", [
      { path: "bookingId", code: "not_found", message: "Booking does not exist." },
    ]);
  }
  booking = await expireIfDue(booking);

  if (booking.status === "expired") {
    throw new AppError("BOOKING_EXPIRED", "This booking's hold has expired.");
  }
  if (booking.status !== "held") {
    throw new AppError(
      "BOOKING_NOT_PAYABLE",
      "Only a held booking can be paid.",
    );
  }

  const schedule = await schedulesCollection.findOne({ _id: booking.scheduleId });
  const [train, route] = schedule
    ? await Promise.all([
        trainsCollection.findOne({ _id: schedule.trainId }),
        routesCollection.findOne({ _id: schedule.routeId }),
      ])
    : [null, null];
  if (
    !schedule ||
    !train ||
    !route ||
    train.active === false ||
    route.active === false ||
    schedule.status !== "scheduled"
  ) {
    throw new AppError(
      "SCHEDULE_CANCELLED",
      "This schedule is no longer bookable.",
    );
  }

  // Every seat interval must still be held live by this booking.
  const liveIntervals = await db
    .collection("seat_inventory")
    .countDocuments({
      scheduleId: booking.scheduleId,
      intervals: {
        $elemMatch: {
          bookingId: booking._id,
          status: "held",
          heldUntil: { $gt: new Date() },
        },
      },
    });
  if (liveIntervals !== booking.segments.length) {
    throw new AppError(
      "BOOKING_NOT_PAYABLE",
      "Your seat hold is no longer active for every seat.",
    );
  }

  // Captured anomalies block new attempts until an admin resolves them.
  const capturedAnomaly = await paymentsCollection.findOne({
    bookingId: booking._id,
    $or: [
      { status: "review" },
      { status: "amount_mismatch", fundsCaptured: true },
    ],
  });
  if (capturedAnomaly) {
    throw new AppError(
      "PAYMENT_REVIEW_REQUIRED",
      "A captured payment on this booking needs admin review before another attempt.",
    );
  }

  const amountPaisa = decimal128ToMinor(booking.totalFare);
  if (amountPaisa < MIN_AMOUNT_PAISE) {
    throw new AppError("AMOUNT_TOO_SMALL", "Booking total is below the 10.00 BDT gateway minimum.");
  }
  if (amountPaisa > MAX_AMOUNT_PAISE) {
    throw new AppError("AMOUNT_TOO_LARGE", "Booking total exceeds the 500000.00 BDT gateway maximum.");
  }

  const attempts = await paymentsCollection.countDocuments({ bookingId: booking._id });

  // Lease handling for an in-flight initiation.
  const activeAttempt = await paymentsCollection.findOne({
    bookingId: booking._id,
    active: true,
  });
  if (
    activeAttempt &&
    activeAttempt.status === "initiating" &&
    activeAttempt.leaseUntil &&
    new Date(activeAttempt.leaseUntil).getTime() > Date.now()
  ) {
    throw new AppError(
      "PAYMENT_INITIATION_IN_PROGRESS",
      "A payment session is already being created for this booking.",
    );
  }
  if (
    activeAttempt &&
    activeAttempt.status === "initiating" &&
    activeAttempt.leaseUntil &&
    new Date(activeAttempt.leaseUntil).getTime() <= Date.now()
  ) {
    // Lease expired ambiguously: query the gateway before replacing it.
    let recovered: Awaited<ReturnType<typeof queryTransaction>> | null = null;
    try {
      recovered = await queryTransaction(activeAttempt.transactionId);
    } catch (error) {
      if (error instanceof GatewayUnavailableError && error.kind === "timeout") {
        throw new AppError(
          "GATEWAY_TIMEOUT",
          "The gateway did not respond in time; query before retrying.",
        );
      }
      throw new AppError(
        "GATEWAY_UNAVAILABLE",
        "The payment gateway is unavailable.",
      );
    }
    if (recovered?.found && recovered.validation?.valId) {
      await processValidatedPayment(
        activeAttempt,
        recovered.validation,
        recovered.redacted,
        "query",
      );
      const refreshed = await reloadBooking(booking._id);
      if (refreshed.status !== "held") {
        throw new AppError(
          "BOOKING_NOT_PAYABLE",
          "This booking can no longer be paid.",
        );
      }
      booking = refreshed;
    }
    // Not found at the gateway: the deactivation below replaces it.
  }

  if (attempts >= MAX_ATTEMPTS) {
    throw new AppError(
      "PAYMENT_ATTEMPTS_EXHAUSTED",
      "Five payment attempts already exist for this booking.",
    );
  }

  const attemptNumber = attempts + 1;
  const transactionId =
    attemptNumber === 1 ? booking.pnr : `${booking.pnr}-R${attemptNumber}`;
  const paymentId = new ObjectId();
  const now = new Date();

  try {
    await withTransaction(async (session) => {
      // Deactivate the previous live attempt (initiated sessions expire
      // locally; a late IPN for it is still processed by transactionId).
      await paymentsCollection.updateMany(
        {
          bookingId: booking._id,
          active: true,
          status: { $in: ["initiating", "initiated"] },
        },
        {
          $set: { active: false, status: "expired", updatedAt: now },
          $inc: { version: 1 },
        },
        { session },
      );

      const doc: PaymentDoc = {
        _id: paymentId,
        bookingId: booking._id,
        pnr: booking.pnr,
        userId,
        provider: "sslcommerz",
        mode: config.mode,
        storeId: config.storeId,
        transactionId,
        attemptNumber,
        idempotencyKey,
        idempotencyPayloadHash: payloadHash,
        amount: booking.totalFare,
        currency: booking.currency,
        status: "initiating",
        fundsCaptured: false,
        active: true,
        leaseUntil: new Date(now.getTime() + INITIATION_LEASE_MS),
        sessionKey: null,
        gatewayUrl: null,
        gatewaySessionExpiresAt: null,
        valId: null,
        bankTranId: null,
        cardType: null,
        cardIssuer: null,
        cardBrand: null,
        cardMasked: null,
        riskLevel: null,
        riskTitle: null,
        gatewayResponse: null,
        validationResponse: null,
        ipnPayloadHash: null,
        ipnState: "none",
        ipnAttempts: 0,
        ipnReceivedAt: null,
        ipnProcessedAt: null,
        ipnLastStatus: null,
        ipnLastError: null,
        failureCode: null,
        refundStatus: "none",
        refundedAmount: Decimal128.fromString("0.00"),
        paidAt: null,
        version: 0,
        createdAt: now,
        updatedAt: now,
      };
      await paymentsCollection.insertOne(doc, { session });
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000) {
      throw new AppError(
        "PAYMENT_INITIATION_IN_PROGRESS",
        "A payment session is already being created for this booking.",
      );
    }
    throw error;
  }

  const payment = (await paymentsCollection.findOne({ _id: paymentId }))!;

  // Gateway call happens after the row commits, outside any transaction.
  let session: Awaited<ReturnType<typeof createSession>>;
  try {
    session = await createSession({
      totalAmount: minorToDecimal(amountPaisa),
      currency: booking.currency,
      transactionId,
      successUrl: callbackUrl("success", booking._id),
      failUrl: callbackUrl("fail", booking._id),
      cancelUrl: callbackUrl("cancel", booking._id),
      ipnUrl: ipnUrl(),
      customer: {
        name: booking.contact.name,
        email: booking.contact.email,
        phone: booking.contact.phone,
        address: "Bangladesh",
        city: "Dhaka",
        postcode: "1000",
        country: "Bangladesh",
      },
      productName: `Railway ticket ${booking.pnr}`,
      itemCount: booking.seatIds.length,
      valueA: booking._id.toString(),
      valueB: booking.pnr,
    });
  } catch (error) {
    if (error instanceof GatewayRejectedError) {
      await paymentsCollection.updateOne(
        { _id: paymentId, status: "initiating" },
        {
          $set: {
            status: "failed",
            active: false,
            leaseUntil: null,
            failureCode: "gateway_rejected",
            updatedAt: new Date(),
          },
          $inc: { version: 1 },
        },
      );
      throw new AppError("GATEWAY_REJECTED", error.message);
    }
    if (error instanceof GatewayUnavailableError && error.kind === "timeout") {
      throw new AppError(
        "GATEWAY_TIMEOUT",
        "The gateway did not respond in time; the attempt stays reserved until its lease expires.",
      );
    }
    if (error instanceof GatewayUnavailableError) {
      throw new AppError(
        "GATEWAY_UNAVAILABLE",
        "The payment gateway is unavailable right now.",
      );
    }
    throw error;
  }

  const initiatedAt = new Date();
  await paymentsCollection.updateOne(
    { _id: paymentId, status: "initiating" },
    {
      $set: {
        status: "initiated",
        sessionKey: session.sessionKey,
        gatewayUrl: session.gatewayUrl,
        gatewaySessionExpiresAt: new Date(initiatedAt.getTime() + GATEWAY_SESSION_TTL_MS),
        leaseUntil: null,
        updatedAt: initiatedAt,
      },
      $inc: { version: 1 },
    },
  );

  const updated = (await paymentsCollection.findOne({ _id: paymentId }))!;
  return { checkout: serializeCheckout(updated ?? payment, booking), replay: false };
}

// ---------------------------------------------------------------------------
// Payment events (idempotent appends)
// ---------------------------------------------------------------------------

async function appendPaymentEvent(
  session: ClientSession | undefined,
  event: {
    transactionId: string;
    paymentId: ObjectId | null;
    type: PaymentEventType;
    valId: string | null;
    dedupeKey: string;
    metadata?: Record<string, unknown> | null;
  },
): Promise<void> {
  await paymentEventsCollection.updateOne(
    { dedupeKey: event.dedupeKey },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        transactionId: event.transactionId,
        paymentId: event.paymentId,
        type: event.type,
        valId: event.valId,
        dedupeKey: event.dedupeKey,
        metadata: event.metadata ?? null,
        createdAt: new Date(),
      },
    },
    { upsert: true, session },
  );
}

async function setIpnEventOutcome(dedupeKey: string, outcome: string): Promise<void> {
  await paymentEventsCollection.updateOne(
    { dedupeKey },
    { $set: { "metadata.outcome": outcome } },
  );
}

// ---------------------------------------------------------------------------
// Finalization (shared by IPN and reconciliation)
// ---------------------------------------------------------------------------

type FinalizeOutcome =
  | "confirmed"
  | "already_confirmed"
  | "duplicate_success"
  | "paid_after_expiry"
  | "amount_mismatch"
  | "tran_mismatch"
  | "review"
  | "rejected";

class FinalizeRetry extends Error {}

function parseValidationAmountPaisa(amount: string | null): bigint | null {
  if (!amount || !/^(0|[1-9]\d*)\.\d{2}$/.test(amount.trim())) return null;
  try {
    return decimal128ToMinor(amount.trim());
  } catch {
    return null;
  }
}

async function processValidatedPayment(
  payment: PaymentDoc,
  validation: NormalizedValidation,
  redacted: Record<string, unknown>,
  source: "ipn" | "query" | "reconcile",
): Promise<FinalizeOutcome> {
  const booking = await reloadBooking(payment.bookingId);
  const liveBooking = await expireIfDue(booking);

  const validatedPaymentFields = {
    validationResponse: redacted,
    valId: validation.valId ?? payment.valId,
    bankTranId: validation.bankTranId ?? payment.bankTranId,
    cardType: validation.cardType ?? payment.cardType,
    cardIssuer: validation.cardIssuer ?? payment.cardIssuer,
    cardBrand: validation.cardBrand ?? payment.cardBrand,
    riskLevel: validation.riskLevel ?? payment.riskLevel,
    riskTitle: validation.riskTitle ?? payment.riskTitle,
    ipnState: "validated" as const,
    ipnProcessedAt: new Date(),
    updatedAt: new Date(),
  };

  // tran_id mismatch: deterministic failure, no cross-transaction effects.
  if (validation.transactionId !== payment.transactionId) {
    await paymentsCollection.updateOne(
      { _id: payment._id, status: { $nin: ["success", "review"] } },
      {
        $set: {
          ...validatedPaymentFields,
          status: "failed",
          active: false,
          failureCode: "tran_mismatch",
        },
        $inc: { version: 1 },
      },
    );
    await appendPaymentEvent(undefined, {
      transactionId: payment.transactionId,
      paymentId: payment._id,
      type: "rejected",
      valId: validation.valId,
      dedupeKey: `payment:${payment._id.toString()}:rejected`,
      metadata: { outcome: "tran_mismatch", source },
    });
    return "tran_mismatch";
  }

  const totalPaisa = decimal128ToMinor(liveBooking.totalFare);
  const validatedPaisa = parseValidationAmountPaisa(validation.amount);
  const mismatch =
    validatedPaisa === null ||
    validatedPaisa !== totalPaisa ||
    validatedPaisa !== decimal128ToMinor(payment.amount) ||
    validation.currency !== payment.currency;

  if (validation.riskLevel === 1) {
    await paymentsCollection.updateOne(
      { _id: payment._id, status: { $nin: ["success"] } },
      {
        $set: {
          ...validatedPaymentFields,
          status: "review",
          active: false,
          fundsCaptured: true,
          failureCode: "risk_review",
        },
        $inc: { version: 1 },
      },
    );
    await appendPaymentEvent(undefined, {
      transactionId: payment.transactionId,
      paymentId: payment._id,
      type: "validated",
      valId: validation.valId,
      dedupeKey: `ipn:${payment.transactionId}:${validation.valId ?? "noval"}:validated`,
      metadata: { outcome: "review", source },
    });
    await enqueueOutbox(undefined, {
      type: "admin_alert",
      dedupeKey: `admin_alert:${payment._id.toString()}:review`,
      payload: { paymentId: payment._id.toString(), bookingId: payment.bookingId.toString(), reason: "risk_review" },
    });
    return "review";
  }

  if (mismatch) {
    const outcome = await withTransaction(async (session) => {
      await paymentsCollection.updateOne(
        { _id: payment._id, status: { $nin: ["success"] } },
        {
          $set: {
            ...validatedPaymentFields,
            status: "amount_mismatch",
            active: false,
            fundsCaptured: true,
            failureCode: "amount_mismatch",
          },
          $inc: { version: 1 },
        },
        { session },
      );
      const freshPayment = (await paymentsCollection.findOne({ _id: payment._id }, { session }))!;
      await createRefundObligation({
        payment: freshPayment,
        reason: "amount_mismatch",
        amountPaisa: validatedPaisa ?? decimal128ToMinor(payment.amount),
        requestedBy: { type: "system" },
        session,
      });
      await paymentsCollection.updateOne(
        { _id: payment._id },
        { $set: { refundStatus: "pending" } },
        { session },
      );
      await appendPaymentEvent(session, {
        transactionId: payment.transactionId,
        paymentId: payment._id,
        type: "validated",
        valId: validation.valId,
        dedupeKey: `ipn:${payment.transactionId}:${validation.valId ?? "noval"}:validated`,
        metadata: { outcome: "amount_mismatch", source },
      });
      await enqueueOutbox(session, {
        type: "admin_alert",
        dedupeKey: `admin_alert:${payment._id.toString()}:amount_mismatch`,
        payload: { paymentId: payment._id.toString(), bookingId: payment.bookingId.toString(), reason: "amount_mismatch" },
      });
      return "amount_mismatch" as const;
    });
    return outcome;
  }

  // Amount/currency/tran all match: finalize transactionally.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await withTransaction(async (session): Promise<FinalizeOutcome> => {
        const now = new Date();
        const freshBooking = await bookingsCollection.findOne(
          { _id: payment.bookingId },
          { session },
        );
        if (!freshBooking) throw new FinalizeRetry();

        if (freshBooking.status === "confirmed") {
          if (freshBooking.successfulPaymentId?.toString() === payment._id.toString()) {
            return "already_confirmed";
          }
          await paymentsCollection.updateOne(
            { _id: payment._id, status: { $nin: ["success"] } },
            {
              $set: {
                ...validatedPaymentFields,
                updatedAt: now,
                status: "duplicate_success",
                active: false,
                fundsCaptured: true,
                paidAt: now,
                failureCode: "duplicate_success",
              },
              $inc: { version: 1 },
            },
            { session },
          );
          const freshPayment = (await paymentsCollection.findOne({ _id: payment._id }, { session }))!;
          await createRefundObligation({
            payment: freshPayment,
            reason: "duplicate_payment",
            amountPaisa: validatedPaisa!,
            requestedBy: { type: "system" },
            session,
          });
          await paymentsCollection.updateOne(
            { _id: payment._id },
            { $set: { refundStatus: "pending" } },
            { session },
          );
          await appendPaymentEvent(session, {
            transactionId: payment.transactionId,
            paymentId: payment._id,
            type: "duplicate_success",
            valId: validation.valId,
            dedupeKey: `payment:${payment._id.toString()}:duplicate_success`,
            metadata: { outcome: "duplicate_success", source },
          });
          return "duplicate_success";
        }

        if (freshBooking.status === "expired" || freshBooking.status === "cancelled") {
          await paymentsCollection.updateOne(
            { _id: payment._id, status: { $nin: ["success"] } },
            {
              $set: {
                ...validatedPaymentFields,
                updatedAt: now,
                status: "paid_after_expiry",
                active: false,
                fundsCaptured: true,
                paidAt: now,
                failureCode: "paid_after_expiry",
              },
              $inc: { version: 1 },
            },
            { session },
          );
          const freshPayment = (await paymentsCollection.findOne({ _id: payment._id }, { session }))!;
          await createRefundObligation({
            payment: freshPayment,
            reason: "paid_after_expiry",
            amountPaisa: validatedPaisa!,
            requestedBy: { type: "system" },
            session,
          });
          await paymentsCollection.updateOne(
            { _id: payment._id },
            { $set: { refundStatus: "pending" } },
            { session },
          );
          await appendPaymentEvent(session, {
            transactionId: payment.transactionId,
            paymentId: payment._id,
            type: "validated",
            valId: validation.valId,
            dedupeKey: `ipn:${payment.transactionId}:${validation.valId ?? "noval"}:validated`,
            metadata: { outcome: "paid_after_expiry", source },
          });
          return "paid_after_expiry";
        }

        if (freshBooking.status !== "held") throw new FinalizeRetry();

        const bookingUpdated = await bookingsCollection.updateOne(
          {
            _id: freshBooking._id,
            status: "held",
            holdExpiresAt: { $gt: now },
          },
          {
            $set: {
              status: "confirmed",
              paymentStatus: "paid",
              confirmedAt: now,
              paidAt: now,
              successfulPaymentId: payment._id,
              activePaymentId: payment._id,
              updatedAt: now,
            },
            $inc: { version: 1 },
          },
          { session },
        );
        if (bookingUpdated.modifiedCount !== 1) throw new FinalizeRetry();

        await moveHeldToConfirmed(session, freshBooking.userId, freshBooking.scheduleId);

        const seatsConfirmed = await confirmBookingSeats({
          scheduleId: freshBooking.scheduleId,
          bookingId: freshBooking._id,
          paymentId: payment._id,
          expectedSeats: freshBooking.segments.length,
          now,
          session,
        });
        if (!seatsConfirmed) {
          throw new AppError(
            "INVENTORY_NOT_SEEDED",
            "Seat intervals could not be confirmed; repair inventory and retry.",
          );
        }

        await paymentsCollection.updateOne(
          { _id: payment._id, status: { $nin: ["success"] } },
          {
            $set: {
              ...validatedPaymentFields,
              updatedAt: now,
              status: "success",
              active: false,
              fundsCaptured: true,
              paidAt: now,
              failureCode: null,
              leaseUntil: null,
            },
            $inc: { version: 1 },
          },
          { session },
        );

        await recordBookingEvent(session, {
          bookingId: freshBooking._id,
          type: "confirmed",
          fromStatus: "held",
          toStatus: "confirmed",
          actor: { type: "system" },
          paymentId: payment._id,
          metadata: { transactionId: payment.transactionId, source },
        });
        await appendPaymentEvent(session, {
          transactionId: payment.transactionId,
          paymentId: payment._id,
          type: "validated",
          valId: validation.valId,
          dedupeKey: `ipn:${payment.transactionId}:${validation.valId ?? "noval"}:validated`,
          metadata: { outcome: "confirmed", source },
        });
        await appendPaymentEvent(session, {
          transactionId: payment.transactionId,
          paymentId: payment._id,
          type: "confirmed",
          valId: validation.valId,
          dedupeKey: `payment:${payment._id.toString()}:confirmed`,
          metadata: { outcome: "confirmed", source },
        });
        await enqueueOutbox(session, {
          type: "ticket_email",
          dedupeKey: `ticket:${freshBooking._id.toString()}`,
          payload: { bookingId: freshBooking._id.toString(), paymentId: payment._id.toString() },
        });
        await enqueueOutbox(session, {
          type: "booking_email",
          dedupeKey: `booking_email:${freshBooking._id.toString()}`,
          payload: { bookingId: freshBooking._id.toString(), paymentId: payment._id.toString() },
        });
        return "confirmed";
      });
    } catch (error) {
      if (error instanceof FinalizeRetry && attempt === 0) {
        continue;
      }
      throw error;
    }
  }
  throw new AppError("INTERNAL_ERROR", "Payment finalization could not complete.");
}

// ---------------------------------------------------------------------------
// IPN processing (PAY-011..PAY-016, PAY-020)
// ---------------------------------------------------------------------------

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function trimmedField(form: Record<string, unknown>, key: string): string {
  const value = form[key];
  return typeof value === "string" ? value.trim() : "";
}

export async function processIpn(form: Record<string, unknown>): Promise<void> {
  const tranId = trimmedField(form, "tran_id");
  const valIdRaw = trimmedField(form, "val_id");
  const statusRaw = trimmedField(form, "status");
  const storeIdRaw = trimmedField(form, "store_id");

  const invalid = (path: string, message: string) =>
    new AppError("VALIDATION_ERROR", "The IPN form is malformed.", [
      { path, code: "invalid_format", message },
    ]);

  if (!tranId || CONTROL_CHARS.test(tranId)) throw invalid("tran_id", "tran_id is required.");
  if (!statusRaw || CONTROL_CHARS.test(statusRaw)) throw invalid("status", "status is required.");
  if (!storeIdRaw || CONTROL_CHARS.test(storeIdRaw)) throw invalid("store_id", "store_id is required.");

  const payment = await paymentsCollection.findOne({ transactionId: tranId });
  const receivedDedupe = `ipn:${tranId}:${valIdRaw || "noval"}:received`;

  if (!payment) {
    await appendPaymentEvent(undefined, {
      transactionId: tranId,
      paymentId: null,
      type: "ipn_received",
      valId: valIdRaw || null,
      dedupeKey: receivedDedupe,
      metadata: { outcome: "unknown_transaction", ipnStatus: statusRaw },
    });
    throw new AppError("UNKNOWN_TRANSACTION", "No payment exists for this transaction.");
  }

  if (storeIdRaw !== payment.storeId) {
    await appendPaymentEvent(undefined, {
      transactionId: tranId,
      paymentId: payment._id,
      type: "ipn_received",
      valId: valIdRaw || null,
      dedupeKey: receivedDedupe,
      metadata: { outcome: "invalid_store", ipnStatus: statusRaw },
    });
    throw new AppError("INVALID_STORE", "The callback does not belong to this store.");
  }

  // Duplicate delivery short-circuit: a previously processed delivery with
  // a terminal outcome is acknowledged without reprocessing. Deliveries
  // that ended in validation_unavailable are reprocessed (gateway retries).
  const existingEvent: any = await paymentEventsCollection.findOne({ dedupeKey: receivedDedupe });
  const priorOutcome = existingEvent?.metadata?.outcome as string | undefined;
  const terminalOutcomes = new Set([
    "confirmed",
    "already_confirmed",
    "duplicate_success",
    "paid_after_expiry",
    "amount_mismatch",
    "review",
    "rejected",
    "failed",
    "cancelled",
    "expired",
    "tran_mismatch",
  ]);
  if (existingEvent && priorOutcome && terminalOutcomes.has(priorOutcome)) {
    return;
  }

  await appendPaymentEvent(undefined, {
    transactionId: tranId,
    paymentId: payment._id,
    type: "ipn_received",
    valId: valIdRaw || null,
    dedupeKey: receivedDedupe,
    metadata: { outcome: "received", ipnStatus: statusRaw },
  });

  const now = new Date();
  await paymentsCollection.updateOne(
    { _id: payment._id },
    {
      $inc: { ipnAttempts: 1 },
      $set: {
        ipnState: statusRaw === "VALID" ? "validating" : payment.ipnState,
        ipnLastStatus: statusRaw,
        ipnReceivedAt: payment.ipnReceivedAt ?? now,
        ipnPayloadHash: payment.ipnPayloadHash ?? null,
        updatedAt: now,
      },
    },
  );

  if (payment.status === "success" && payment.ipnState === "validated") {
    await setIpnEventOutcome(receivedDedupe, "duplicate");
    return;
  }

  const statusUpper = statusRaw.toUpperCase();

  if (statusUpper !== "VALID") {
    const terminalMap: Record<string, PaymentDoc["status"]> = {
      FAILED: "failed",
      CANCELLED: "cancelled",
      EXPIRED: "expired",
      UNATTEMPTED: "failed",
    };
    const mapped = terminalMap[statusUpper] ?? "failed";
    await paymentsCollection.updateOne(
      { _id: payment._id, status: { $in: ["initiating", "initiated"] } },
      {
        $set: {
          status: mapped,
          active: false,
          leaseUntil: null,
          ipnState: "rejected",
          ipnLastStatus: statusRaw,
          ipnProcessedAt: now,
          failureCode: `gateway_${statusUpper.toLowerCase()}`,
          updatedAt: now,
        },
        $inc: { version: 1 },
      },
    );
    await setIpnEventOutcome(receivedDedupe, mapped);
    logger.info("IPN non-VALID recorded", {
      transactionId: tranId,
      ipnStatus: statusRaw,
      paymentStatus: mapped,
    });
    return;
  }

  if (!valIdRaw) {
    await setIpnEventOutcome(receivedDedupe, "invalid_form");
    throw invalid("val_id", "val_id is required for VALID notifications.");
  }

  let validationResult: Awaited<ReturnType<typeof validateTransaction>>;
  try {
    validationResult = await validateTransaction(valIdRaw);
  } catch (error) {
    if (error instanceof ValidationUnavailableError) {
      await paymentsCollection.updateOne(
        { _id: payment._id },
        {
          $set: {
            ipnState: "error",
            ipnLastError: "VALIDATION_UNAVAILABLE",
            updatedAt: new Date(),
          },
        },
      );
      await setIpnEventOutcome(receivedDedupe, "validation_unavailable");
      throw new AppError(
        "VALIDATION_UNAVAILABLE",
        "Order validation is temporarily unavailable.",
      );
    }
    throw error;
  }

  const { validation, redacted } = validationResult;

  if (validation.apiConnect !== "DONE") {
    await paymentsCollection.updateOne(
      { _id: payment._id },
      {
        $set: {
          ipnState: "error",
          ipnLastError: "VALIDATION_UNAVAILABLE",
          updatedAt: new Date(),
        },
      },
    );
    await setIpnEventOutcome(receivedDedupe, "validation_unavailable");
    throw new AppError(
      "VALIDATION_UNAVAILABLE",
      "Order validation is temporarily unavailable.",
    );
  }

  if (validation.status !== "VALID" && validation.status !== "VALIDATED") {
    await paymentsCollection.updateOne(
      { _id: payment._id, status: { $in: ["initiating", "initiated", "failed"] } },
      {
        $set: {
          status: "failed",
          active: false,
          leaseUntil: null,
          ipnState: "rejected",
          ipnLastStatus: statusRaw,
          ipnLastError: "validation_rejected",
          ipnProcessedAt: now,
          failureCode: "validation_rejected",
          validationResponse: redacted,
          valId: validation.valId ?? valIdRaw,
          updatedAt: now,
        },
        $inc: { version: 1 },
      },
    );
    await appendPaymentEvent(undefined, {
      transactionId: tranId,
      paymentId: payment._id,
      type: "rejected",
      valId: valIdRaw,
      dedupeKey: `payment:${payment._id.toString()}:rejected`,
      metadata: { outcome: "rejected", validationStatus: validation.status },
    });
    await setIpnEventOutcome(receivedDedupe, "rejected");
    return;
  }

  const freshPayment = (await paymentsCollection.findOne({ _id: payment._id }))!;
  const outcome = await processValidatedPayment(freshPayment, validation, redacted, "ipn");
  await setIpnEventOutcome(receivedDedupe, outcome);
}

// ---------------------------------------------------------------------------
// Reconcile (PAY-018) and status reads (PAY-019)
// ---------------------------------------------------------------------------

const reconcileWindows = new Map<string, number[]>();

function enforceReconcileRateLimit(key: string): void {
  const now = Date.now();
  const windowMs = 60_000;
  const hits = (reconcileWindows.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= 3) {
    throw new AppError("RATE_LIMITED", "Reconciliation is limited to 3 per minute per booking.", [
      { path: "bookingId", code: "rate_limited", message: "Wait a moment and try again." },
    ]);
  }
  hits.push(now);
  reconcileWindows.set(key, hits);
}

export interface ReconcileResult {
  bookingId: string;
  bookingStatus: string;
  paymentStatus: string;
  transactionId: string;
  outcome: "confirmed" | "already_confirmed" | "still_pending" | "not_found" | "failed" | "refund_queued";
}

export async function reconcileBookingPayment(
  ctx: AuthContext,
  rawBookingId: string,
): Promise<ReconcileResult> {
  const visible = await loadVisibleBooking(rawBookingId, ctx);
  let booking = await expireIfDue(visible.booking);
  const userId = ownerObjectId(ctx);
  enforceReconcileRateLimit(`${userId.toString()}:${booking._id.toString()}`);

  const latestAttempt = await paymentsCollection.findOne(
    { bookingId: booking._id },
    { sort: { attemptNumber: -1 } },
  );
  const successfulAttempt = booking.successfulPaymentId
    ? await paymentsCollection.findOne({ _id: booking.successfulPaymentId })
    : null;

  const baseResult = (outcome: ReconcileResult["outcome"]): ReconcileResult => ({
    bookingId: booking._id.toString(),
    bookingStatus: booking.status,
    paymentStatus: booking.paymentStatus,
    transactionId:
      successfulAttempt?.transactionId ?? latestAttempt?.transactionId ?? booking.pnr,
    outcome,
  });

  if (booking.status === "confirmed") {
    return baseResult("already_confirmed");
  }
  if (booking.status === "expired" || booking.status === "cancelled") {
    const paidLate = await paymentsCollection.findOne({
      bookingId: booking._id,
      status: { $in: ["paid_after_expiry", "duplicate_success"] },
      fundsCaptured: true,
    });
    if (paidLate) return baseResult("refund_queued");
    if (!latestAttempt) {
      throw new AppError(
        "BOOKING_NOT_HELD",
        "This booking is terminal and has no payment to reconcile.",
      );
    }
    // Funds may have been captured after expiry without an IPN reaching us
    // (e.g. locally hosted return): fall through to the gateway query,
    // whose VALID result finalizes as paid_after_expiry + refund.
  }

  if (!latestAttempt) return baseResult("not_found");

  let queried: Awaited<ReturnType<typeof queryTransaction>>;
  try {
    queried = await queryTransaction(latestAttempt.transactionId);
  } catch (error) {
    if (error instanceof GatewayUnavailableError && error.kind === "timeout") {
      throw new AppError("GATEWAY_TIMEOUT", "The gateway did not respond in time.");
    }
    throw new AppError("GATEWAY_UNAVAILABLE", "The payment gateway is unavailable.");
  }

  if (!queried.found || !queried.validation) {
    if (booking.status !== "held") {
      throw new AppError(
        "BOOKING_NOT_HELD",
        "This booking is terminal and has no payment to reconcile.",
      );
    }
    return baseResult("still_pending");
  }

  const validation = queried.validation;
  const validStatuses = new Set(["VALID", "VALIDATED", "FOUND"]);
  if (
    validation.status &&
    !validStatuses.has(validation.status) &&
    validation.status !== "UNATTEMPTED"
  ) {
    await paymentsCollection.updateOne(
      { _id: latestAttempt._id, status: { $in: ["initiating", "initiated"] } },
      {
        $set: {
          status: "failed",
          active: false,
          leaseUntil: null,
          ipnState: "rejected",
          failureCode: "validation_rejected",
          validationResponse: queried.redacted,
          updatedAt: new Date(),
        },
        $inc: { version: 1 },
      },
    );
    return baseResult("failed");
  }
  if (!validation.status || !validStatuses.has(validation.status)) {
    return baseResult("still_pending");
  }

  const outcome = await processValidatedPayment(latestAttempt, validation, queried.redacted, "reconcile");
  booking = await reloadBooking(booking._id);

  switch (outcome) {
    case "confirmed":
      return baseResult("confirmed");
    case "already_confirmed":
      return baseResult("already_confirmed");
    case "duplicate_success":
    case "paid_after_expiry":
      return baseResult("refund_queued");
    case "amount_mismatch":
    case "tran_mismatch":
      return baseResult("failed");
    case "review":
      return baseResult("still_pending");
    default:
      return baseResult("failed");
  }
}

export interface PaymentStatusDto {
  payment: Record<string, unknown>;
  booking: {
    id: string;
    pnr: string;
    status: string;
    paymentStatus: string;
    totalFare: string;
    currency: string;
    holdExpiresAt: string | null;
    confirmedAt: string | null;
    cancelledAt: string | null;
  };
  gateway: {
    mode: string;
    gatewayUrl: string | null;
    gatewaySessionExpiresAt: string | null;
  };
  nextAction: "poll" | "redirect_to_gateway" | "retry_payment" | "wait_for_admin" | "none";
}

export async function getPaymentStatus(
  ctx: AuthContext,
  rawPaymentId: string,
): Promise<PaymentStatusDto> {
  const paymentId = tryParseObjectId(rawPaymentId);
  if (!paymentId) {
    throw new AppError("VALIDATION_ERROR", "The request failed validation.", [
      { path: "id", code: "invalid_format", message: "Payment id must be a 24-character id." },
    ]);
  }
  const payment = await paymentsCollection.findOne({ _id: paymentId });
  if (!payment) {
    throw new AppError("PAYMENT_NOT_FOUND", "Payment not found.");
  }
  const userId = ownerObjectId(ctx);
  const isOwner = payment.userId.toString() === userId.toString();
  if (!isOwner) {
    if (ctx.role !== "admin") {
      throw new AppError("PAYMENT_NOT_FOUND", "Payment not found.");
    }
    await assertDbAdmin(ctx);
  }

  let booking = await reloadBooking(payment.bookingId);
  booking = await expireIfDue(booking);

  const now = Date.now();
  const sessionLive =
    payment.status === "initiated" &&
    payment.gatewaySessionExpiresAt !== null &&
    new Date(payment.gatewaySessionExpiresAt).getTime() > now;
  const holdLive =
    booking.status === "held" &&
    booking.holdExpiresAt !== null &&
    new Date(booking.holdExpiresAt).getTime() > now;

  const full = serializePayment(payment);
  const paymentSubset: Record<string, unknown> = {
    id: full.id,
    bookingId: full.bookingId,
    pnr: full.pnr,
    transactionId: full.transactionId,
    attemptNumber: full.attemptNumber,
    amount: full.amount,
    currency: full.currency,
    status: full.status,
    fundsCaptured: full.fundsCaptured,
    refundStatus: full.refundStatus,
    refundedAmount: full.refundedAmount,
    ipnState: full.ipnState,
    failureCode: full.failureCode,
    paidAt: full.paidAt,
    createdAt: full.createdAt,
    updatedAt: full.updatedAt,
  };

  let nextAction: PaymentStatusDto["nextAction"];
  if (payment.status === "review" || (payment.status === "amount_mismatch" && payment.fundsCaptured)) {
    nextAction = "wait_for_admin";
  } else if (
    payment.status === "success" ||
    payment.status === "duplicate_success" ||
    payment.status === "paid_after_expiry" ||
    booking.status === "confirmed" ||
    booking.status === "cancelled" ||
    booking.status === "expired"
  ) {
    nextAction = "none";
  } else if (payment.status === "initiated" && holdLive && sessionLive) {
    nextAction = "redirect_to_gateway";
  } else if (payment.status === "initiating") {
    nextAction = "poll";
  } else if (
    ["failed", "cancelled", "expired"].includes(payment.status) &&
    holdLive
  ) {
    nextAction = "retry_payment";
  } else {
    nextAction = "poll";
  }

  return {
    payment: paymentSubset,
    booking: {
      id: booking._id.toString(),
      pnr: booking.pnr,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      totalFare: minorToDecimal(decimal128ToMinor(booking.totalFare)),
      currency: booking.currency,
      holdExpiresAt: booking.holdExpiresAt ? booking.holdExpiresAt.toISOString() : null,
      confirmedAt: booking.confirmedAt ? booking.confirmedAt.toISOString() : null,
      cancelledAt: booking.cancelledAt ? booking.cancelledAt.toISOString() : null,
    },
    gateway: {
      mode: payment.mode,
      gatewayUrl: payment.status === "initiated" && holdLive && sessionLive ? payment.gatewayUrl : null,
      gatewaySessionExpiresAt: payment.gatewaySessionExpiresAt
        ? payment.gatewaySessionExpiresAt.toISOString()
        : null,
    },
    nextAction,
  };
}
