import { Decimal128, ObjectId, type Filter, type WithId } from "mongodb";
import { withTransaction } from "../../db/transaction.ts";
import { db } from "../../config/db.ts";
import type { AuthContext } from "../../auth/verify.ts";
import { normalizeRole } from "../../auth/roles.ts";
import { AppError } from "../../lib/errors.ts";
import { decimal128ToMinor, minorToDecimal } from "../../lib/money.ts";
import { generatePnr, isActiveHoldDuplicateKey, isIdempotencyDuplicateKey, isPnrDuplicateKey } from "../../lib/pnr.ts";
import { notFound, tryParseObjectId } from "../../lib/validation.ts";
import {
  coachesCollection,
  routesCollection,
  seatsCollection,
  stationsCollection,
  trainsCollection,
  toIsoString,
  type SeatClass,
} from "../catalog/types.ts";
import {
  schedulesCollection,
  seatInventoryCollection,
} from "../schedules/types.ts";
import {
  bookingsCollection,
  moneyString,
  type BookingDoc,
  type CancellationDoc,
} from "./types.ts";
import type {
  CancelBookingInput,
  CreateBookingInput,
  ListBookingsQuery,
} from "./schemas.ts";
import { acquireSeatInterval, releaseBookingIntervals } from "./inventory.service.ts";
import {
  decrementConfirmedQuota,
  decrementHeldQuota,
  ensureQuotaDoc,
  incrementHeldQuota,
} from "./quotas.service.ts";
import { recordBookingEvent } from "./events.service.ts";
import { expireBookingIfDue, expireDueHoldsForUser } from "./expiry.service.ts";
import { writeAuditLog } from "../admin/audit.service.ts";
import type { AuditActor } from "../catalog/stations.service.ts";
import {
  computePassengerRefund,
  REFUND_ADMIN_OVERRIDE_POLICY,
  REFUND_NONE_POLICY,
  parseRefundAmountPaisa,
} from "./cancellation.ts";

export const HOLD_TTL_MS = 10 * 60 * 1000;
const MAX_PNR_ATTEMPTS = 5;

const usersCollection = db.collection("users");

function ownerObjectId(ctx: AuthContext): ObjectId {
  const id = tryParseObjectId(ctx.userId);
  if (!id) throw new AppError("UNAUTHENTICATED", "Authentication is required.");
  return id;
}

async function assertDbAdmin(ctx: AuthContext): Promise<void> {
  const userId = ownerObjectId(ctx);
  const user = await usersCollection.findOne(
    { _id: userId },
    { projection: { role: 1 } },
  );
  if (!user || normalizeRole((user as { role?: unknown }).role) !== "admin") {
    throw new AppError(
      "ROLE_CHANGED",
      "Your admin role is no longer active. Sign in again.",
    );
  }
}

interface VisibleBooking {
  booking: BookingDoc;
  isOwner: boolean;
}

/**
 * Owner-or-admin visibility. Foreign passengers get 404 (existence must not
 * leak); demoted admins are treated as foreign.
 */
export async function loadVisibleBooking(
  rawId: string,
  ctx: AuthContext,
): Promise<VisibleBooking> {
  const id = tryParseObjectId(rawId);
  if (!id) throw notFound("Booking not found.");
  const booking = await bookingsCollection.findOne({ _id: id });
  if (!booking) throw notFound("Booking not found.");
  const userId = ownerObjectId(ctx);
  if (booking.userId.toString() === userId.toString()) {
    return { booking, isOwner: true };
  }
  if (ctx.role === "admin") {
    const user = await usersCollection.findOne(
      { _id: userId },
      { projection: { role: 1 } },
    );
    if (user && normalizeRole((user as { role?: unknown }).role) === "admin") {
      return { booking, isOwner: false };
    }
  }
  throw notFound("Booking not found.");
}

function maskIdNumber(idNumber: string): string {
  if (idNumber.length <= 4) return "*".repeat(idNumber.length);
  return "*".repeat(idNumber.length - 4) + idNumber.slice(-4);
}

export interface BookingPassengerDto {
  passengerId: string;
  name: string;
  age: number;
  gender: string;
  idType: string;
  idNumberMasked: string;
  seatId: string;
  fare: string;
}

export interface BookingSeatDto {
  seatId: string;
  coachCode: string;
  seatNumber: string;
  class: SeatClass;
  fare: string;
}

export interface BookingJourneyDto {
  trainId: string;
  trainNumber: string;
  trainName: string;
  operator: string;
  routeId: string;
  routeName: string;
  originStationId: string;
  originCode: string;
  originName: string;
  destinationStationId: string;
  destinationCode: string;
  destinationName: string;
  fromIdx: number;
  toIdx: number;
  departureTime: string;
  arrivalTime: string;
  date: string;
  class: SeatClass;
}

export interface BookingDto {
  id: string;
  userId: string;
  pnr: string;
  status: string;
  paymentStatus: string;
  scheduleId: string;
  journey: BookingJourneyDto;
  fromIdx: number;
  toIdx: number;
  seats: BookingSeatDto[];
  passengers: BookingPassengerDto[];
  contact: { name: string; email: string; phone: string };
  fareBreakdown: {
    subtotal: string;
    taxRate: string;
    taxAmount: string;
    discount: string;
    total: string;
  };
  totalFare: string;
  currency: string;
  holdExpiresAt: string | null;
  holdSecondsRemaining: number | null;
  activePaymentId: string | null;
  successfulPaymentId: string | null;
  confirmedAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  cancellation: {
    reason: string;
    requestedBy: string;
    refundPolicy: string;
    refundAmount: string;
  } | null;
  ticketAvailable: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

async function seatDtosForBookings(
  docs: BookingDoc[],
): Promise<Map<string, BookingSeatDto[]>> {
  const result = new Map<string, BookingSeatDto[]>();
  if (docs.length === 0) return result;
  const seatIds = [...new Set(docs.flatMap((doc) => doc.seatIds.map((id) => id.toString())))].map(
    (id) => new ObjectId(id),
  );
  const seats = await seatsCollection.find({ _id: { $in: seatIds } }).toArray();
  const seatById = new Map(seats.map((seat) => [seat._id.toString(), seat]));
  const coachIds = [...new Set(seats.map((seat) => seat.coachId.toString()))].map(
    (id) => new ObjectId(id),
  );
  const coaches =
    coachIds.length > 0
      ? await coachesCollection.find({ _id: { $in: coachIds } }).toArray()
      : [];
  const coachById = new Map(coaches.map((coach) => [coach._id.toString(), coach]));

  for (const doc of docs) {
    const fareBySeat = new Map(
      doc.segments.map((segment) => [segment.seatId.toString(), segment.fare]),
    );
    result.set(
      doc._id.toString(),
      doc.seatIds.map((seatId) => {
        const seat = seatById.get(seatId.toString());
        const coach = seat ? coachById.get(seat.coachId.toString()) : undefined;
        return {
          seatId: seatId.toString(),
          coachCode: coach?.code ?? "",
          seatNumber: seat?.seatNumber ?? "",
          class: seat?.class ?? doc.journey.class,
          fare: moneyString(fareBySeat.get(seatId.toString()) ?? "0.00"),
        };
      }),
    );
  }
  return result;
}

function holdSecondsRemaining(doc: BookingDoc, now: Date): number | null {
  if (doc.status !== "held" || !doc.holdExpiresAt) return null;
  const remaining = new Date(doc.holdExpiresAt).getTime() - now.getTime();
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}

function serializeBooking(
  doc: BookingDoc | WithId<BookingDoc>,
  seats: BookingSeatDto[],
  now: Date = new Date(),
): BookingDto {
  const journey = doc.journey;
  const showHoldUntil =
    doc.status === "held" || doc.status === "expired";
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    pnr: doc.pnr,
    status: doc.status,
    paymentStatus: doc.paymentStatus,
    scheduleId: doc.scheduleId.toString(),
    journey: {
      trainId: journey.trainId.toString(),
      trainNumber: journey.trainNumber,
      trainName: journey.trainName,
      operator: journey.operator,
      routeId: journey.routeId.toString(),
      routeName: journey.routeName,
      originStationId: journey.originStationId.toString(),
      originCode: journey.originCode,
      originName: journey.originName,
      destinationStationId: journey.destinationStationId.toString(),
      destinationCode: journey.destinationCode,
      destinationName: journey.destinationName,
      fromIdx: journey.fromIdx,
      toIdx: journey.toIdx,
      departureTime: toIsoString(journey.departureTime),
      arrivalTime: toIsoString(journey.arrivalTime),
      date: journey.date,
      class: journey.class,
    },
    fromIdx: journey.fromIdx,
    toIdx: journey.toIdx,
    seats,
    passengers: doc.passengers.map((passenger) => ({
      passengerId: passenger.passengerId.toString(),
      name: passenger.name,
      age: passenger.age,
      gender: passenger.gender,
      idType: passenger.idType,
      idNumberMasked: maskIdNumber(passenger.idNumber),
      seatId: passenger.seatId.toString(),
      fare: moneyString(passenger.fare),
    })),
    contact: doc.contact,
    fareBreakdown: {
      subtotal: moneyString(doc.fareBreakdown.subtotal),
      taxRate: moneyString(doc.fareBreakdown.taxRate),
      taxAmount: moneyString(doc.fareBreakdown.taxAmount),
      discount: moneyString(doc.fareBreakdown.discount),
      total: moneyString(doc.fareBreakdown.total),
    },
    totalFare: moneyString(doc.totalFare),
    currency: doc.currency,
    holdExpiresAt:
      showHoldUntil && doc.holdExpiresAt ? toIsoString(doc.holdExpiresAt) : null,
    holdSecondsRemaining: holdSecondsRemaining(doc, now),
    activePaymentId: doc.activePaymentId?.toString() ?? null,
    successfulPaymentId: doc.successfulPaymentId?.toString() ?? null,
    confirmedAt: doc.confirmedAt ? toIsoString(doc.confirmedAt) : null,
    paidAt: doc.paidAt ? toIsoString(doc.paidAt) : null,
    cancelledAt: doc.cancelledAt ? toIsoString(doc.cancelledAt) : null,
    cancellation: doc.cancellation
      ? {
          reason: doc.cancellation.reason,
          requestedBy: doc.cancellation.requestedBy.toString(),
          refundPolicy: doc.cancellation.refundPolicy,
          refundAmount: moneyString(doc.cancellation.refundAmount),
        }
      : null,
    ticketAvailable: doc.status === "confirmed",
    version: doc.version ?? 0,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}

export interface BookingDetailDto extends BookingDto {
  payment: {
    activePaymentId: string | null;
    successfulPaymentId: string | null;
    lastAttemptStatus: string | null;
    attempts: 0;
  };
  actions: {
    canPay: boolean;
    canCancel: boolean;
    canDownloadTicket: boolean;
    canRetryPayment: boolean;
  };
}

function serializeDetail(
  doc: BookingDoc,
  seats: BookingSeatDto[],
  now: Date,
): BookingDetailDto {
  const base = serializeBooking(doc, seats, now);
  const holdLive =
    doc.status === "held" &&
    doc.holdExpiresAt !== null &&
    new Date(doc.holdExpiresAt).getTime() > now.getTime();
  const confirmedCancellable =
    doc.status === "confirmed" &&
    new Date(doc.journey.departureTime).getTime() > now.getTime();
  return {
    ...base,
    payment: {
      activePaymentId: doc.activePaymentId?.toString() ?? null,
      successfulPaymentId: doc.successfulPaymentId?.toString() ?? null,
      lastAttemptStatus: null,
      attempts: 0,
    },
    actions: {
      canPay: holdLive,
      canCancel: holdLive || confirmedCancellable,
      canDownloadTicket: doc.status === "confirmed",
      canRetryPayment: holdLive,
    },
  };
}

function validatePassengers(input: CreateBookingInput): void {
  const issues: Array<{ path: string; code: string; message: string }> = [];
  input.passengers.forEach((passenger, index) => {
    const name = passenger.name.trim();
    if (name.length < 1 || name.length > 120) {
      issues.push({
        path: `passengers.${index}.name`,
        code: "invalid_value",
        message: "Passenger name must be 1-120 characters.",
      });
    }
    if (!Number.isInteger(passenger.age) || passenger.age < 0 || passenger.age > 120) {
      issues.push({
        path: `passengers.${index}.age`,
        code: "invalid_value",
        message: "Age must be an integer between 0 and 120.",
      });
    }
    if (!/^[A-Za-z0-9]{4,30}$/.test(passenger.idNumber)) {
      issues.push({
        path: `passengers.${index}.idNumber`,
        code: "invalid_format",
        message: "ID number must be 4-30 alphanumeric characters.",
      });
    }
  });
  if (issues.length > 0) {
    throw new AppError("INVALID_PASSENGER", "Passenger details failed validation.", issues);
  }
}

export interface CreateBookingResult {
  booking: BookingDto;
  replay: boolean;
}

export async function createBooking(
  ctx: AuthContext,
  input: CreateBookingInput,
  idempotencyKey: string,
  payloadHash: string,
): Promise<CreateBookingResult> {
  const userId = ownerObjectId(ctx);

  // Persist any due holds first so BR13 and the replay check see live state.
  await expireDueHoldsForUser(userId);

  const existing = await bookingsCollection.findOne({ userId, idempotencyKey });
  if (existing) {
    if (existing.idempotencyPayloadHash !== payloadHash) {
      throw new AppError(
        "IDEMPOTENCY_KEY_REUSED",
        "This Idempotency-Key was already used with a different booking payload.",
      );
    }
    const [seatMap] = await Promise.all([seatDtosForBookings([existing])]);
    return {
      booking: serializeBooking(existing, seatMap.get(existing._id.toString()) ?? []),
      replay: true,
    };
  }

  const schedule = await schedulesCollection.findOne({
    _id: new ObjectId(input.scheduleId),
  });
  if (!schedule) {
    throw new AppError("SCHEDULE_NOT_FOUND", "Schedule not found.", [
      { path: "scheduleId", code: "not_found", message: "Schedule does not exist." },
    ]);
  }
  const [train, route] = await Promise.all([
    trainsCollection.findOne({ _id: schedule.trainId }),
    routesCollection.findOne({ _id: schedule.routeId }),
  ]);
  const now = new Date();
  if (
    !train ||
    !route ||
    train.active === false ||
    route.active === false ||
    schedule.status !== "scheduled" ||
    new Date(schedule.departureTime).getTime() <= now.getTime()
  ) {
    throw new AppError(
      "SCHEDULE_NOT_BOOKABLE",
      "This schedule is no longer bookable.",
      [
        {
          path: "scheduleId",
          code: "not_bookable",
          message: "Schedule is cancelled, departed, or retired.",
        },
      ],
    );
  }

  const lastIdx = route.stops.length - 1;
  if (input.fromIdx < 0 || input.toIdx > lastIdx || input.fromIdx >= input.toIdx) {
    throw new AppError("VALIDATION_ERROR", "The request failed validation.", [
      {
        path: "toIdx",
        code: "invalid_value",
        message: `Segment must satisfy 0 <= fromIdx < toIdx <= ${lastIdx}.`,
      },
    ]);
  }

  const seatIds = input.seats.map((id) => new ObjectId(id));
  const seatDocs = await seatsCollection
    .find({ _id: { $in: seatIds } })
    .toArray();
  const seatById = new Map(seatDocs.map((seat) => [seat._id.toString(), seat]));

  const missingIssues = input.seats
    .map((id, index) => ({ id, index }))
    .filter(({ id }) => !seatById.has(id))
    .map(({ index }) => ({
      path: `seats.${index}`,
      code: "not_found",
      message: `Seat at position ${index} does not exist.`,
    }));
  if (missingIssues.length > 0) {
    throw new AppError("VALIDATION_ERROR", "The request failed validation.", missingIssues);
  }

  const wrongTrainIssues = input.seats
    .map((id, index) => ({ id, index, seat: seatById.get(id)! }))
    .filter(({ seat }) => seat.trainId.toString() !== schedule.trainId.toString())
    .map(({ index }) => ({
      path: `seats.${index}`,
      code: "invalid_value",
      message: `Seat at position ${index} does not belong to this schedule's train.`,
    }));
  if (wrongTrainIssues.length > 0) {
    throw new AppError("VALIDATION_ERROR", "The request failed validation.", wrongTrainIssues);
  }

  const coachIds = [...new Set(seatDocs.map((seat) => seat.coachId.toString()))].map(
    (id) => new ObjectId(id),
  );
  const coachDocs = await coachesCollection.find({ _id: { $in: coachIds } }).toArray();
  const coachById = new Map(coachDocs.map((coach) => [coach._id.toString(), coach]));
  const retiredIssues = input.seats
    .map((id, index) => ({ id, index, seat: seatById.get(id)! }))
    .filter(({ seat }) => {
      const coach = coachById.get(seat.coachId.toString());
      return !coach || coach.active === false;
    })
    .map(({ index }) => ({
      path: `seats.${index}`,
      code: "conflict",
      message: `Seat at position ${index} is in a retired coach and cannot be booked.`,
    }));
  if (retiredIssues.length > 0) {
    throw new AppError("SEAT_UNAVAILABLE", "A requested seat is unavailable for this segment.", retiredIssues);
  }

  const classes = new Set(seatDocs.map((seat) => seat.class));
  if (classes.size > 1) {
    throw new AppError("CLASS_MISMATCH", "All seats in a booking must be the same class.", [
      {
        path: "seats",
        code: "invalid_value",
        message: "Select seats from a single class (BR12).",
      },
    ]);
  }
  const seatClass = seatDocs[0]!.class;

  validatePassengers(input);

  if (input.couponCode !== undefined) {
    throw new AppError("COUPON_INVALID", "This coupon code is not valid.", [
      {
        path: "couponCode",
        code: "invalid_coupon",
        message: "Coupon codes are not recognised in this version.",
      },
    ]);
  }

  const farePaisa = decimal128ToMinor(schedule.fareByClass[seatClass]);
  const subtotalPaisa = farePaisa * BigInt(seatIds.length);
  const fareDoc = Decimal128.fromString(minorToDecimal(farePaisa));
  const subtotalDoc = Decimal128.fromString(minorToDecimal(subtotalPaisa));
  const zeroDoc = Decimal128.fromString("0.00");

  const fromStop = route.stops[input.fromIdx]!;
  const toStop = route.stops[input.toIdx]!;
  const segmentDeparture = new Date(
    new Date(schedule.departureTime).getTime() + fromStop.departureOffsetMin * 60_000,
  );
  const segmentArrival = new Date(
    new Date(schedule.departureTime).getTime() + toStop.arrivalOffsetMin * 60_000,
  );
  const [originStation, destinationStation] = await Promise.all([
    stationsCollection.findOne({ _id: fromStop.stationId }),
    stationsCollection.findOne({ _id: toStop.stationId }),
  ]);

  await ensureQuotaDoc(userId, schedule._id);

  let lastPnrError: unknown = null;
  for (let attempt = 1; attempt <= MAX_PNR_ATTEMPTS; attempt += 1) {
    const pnr = generatePnr();
    const bookingId = new ObjectId();
    try {
      const created = await withTransaction(async (session) => {
        const attemptNow = new Date();
        const heldUntil = new Date(attemptNow.getTime() + HOLD_TTL_MS);

        // Re-check schedule state inside the transaction snapshot so a
        // schedule cancelled concurrently cannot be booked against.
        const freshSchedule = await schedulesCollection.findOne(
          { _id: schedule._id },
          { session, projection: { status: 1, departureTime: 1 } },
        );
        if (
          !freshSchedule ||
          freshSchedule.status !== "scheduled" ||
          new Date(freshSchedule.departureTime).getTime() <= attemptNow.getTime()
        ) {
          throw new AppError(
            "SCHEDULE_NOT_BOOKABLE",
            "This schedule is no longer bookable.",
          );
        }

        const liveHold = await bookingsCollection.findOne(
          { userId, status: "held" },
          { session, projection: { _id: 1 } },
        );
        if (liveHold) {
          throw new AppError(
            "ACTIVE_HOLD_EXISTS",
            "You already have an active hold. Release it before booking again.",
          );
        }

        await incrementHeldQuota(session, userId, schedule._id);

        const sortedEntries = input.seats
          .map((id, index) => ({ id, index }))
          .sort((a, b) => a.id.localeCompare(b.id));
        for (const entry of sortedEntries) {
          const acquired = await acquireSeatInterval({
            scheduleId: schedule._id,
            seatId: new ObjectId(entry.id),
            bookingId,
            fromIdx: input.fromIdx,
            toIdx: input.toIdx,
            heldUntil,
            now: attemptNow,
            session,
          });
          if (!acquired) {
            const doc = await seatInventoryCollection.findOne(
              { scheduleId: schedule._id, seatId: new ObjectId(entry.id) },
              { session, projection: { _id: 1 } },
            );
            if (!doc) {
              throw new AppError(
                "INVENTORY_NOT_SEEDED",
                "Seat inventory is incomplete for this schedule; an admin must repair it before booking.",
                [
                  {
                    path: `seats.${entry.index}`,
                    code: "not_seeded",
                    message: "Seat inventory document is missing.",
                  },
                ],
              );
            }
            const seat = seatById.get(entry.id);
            throw new AppError(
              "SEAT_UNAVAILABLE",
              "A requested seat is unavailable for this segment.",
              [
                {
                  path: `seats.${entry.index}`,
                  code: "conflict",
                  message: `Seat ${seat?.seatNumber ?? entry.index} is unavailable for this segment.`,
                },
              ],
            );
          }
        }

        const distanceKm = Decimal128.fromString(
          minorToDecimal(
            decimal128ToMinor(toStop.distanceKm) - decimal128ToMinor(fromStop.distanceKm),
          ),
        );

        const doc: BookingDoc = {
          _id: bookingId,
          pnr,
          userId,
          scheduleId: schedule._id,
          status: "held",
          paymentStatus: "pending",
          seatIds,
          segments: seatIds.map((seatId) => ({
            seatId,
            fromIdx: input.fromIdx,
            toIdx: input.toIdx,
            distanceKm,
            fare: fareDoc,
          })),
          passengers: input.passengers.map((passenger, index) => ({
            passengerId: new ObjectId(),
            name: passenger.name.trim(),
            age: passenger.age,
            gender: passenger.gender,
            idType: passenger.idType,
            idNumber: passenger.idNumber,
            seatId: seatIds[index]!,
            fare: fareDoc,
          })),
          journey: {
            trainId: train._id,
            trainNumber: train.number ?? "",
            trainName: train.name ?? "",
            operator: train.operator ?? "",
            routeId: route._id,
            routeName: route.name,
            originStationId: fromStop.stationId,
            originCode: originStation?.code ?? "",
            originName: originStation?.name ?? "",
            destinationStationId: toStop.stationId,
            destinationCode: destinationStation?.code ?? "",
            destinationName: destinationStation?.name ?? "",
            fromIdx: input.fromIdx,
            toIdx: input.toIdx,
            departureTime: segmentDeparture,
            arrivalTime: segmentArrival,
            date: schedule.date.toISOString().slice(0, 10),
            class: seatClass,
          },
          contact: {
            name: input.contact.name,
            email: input.contact.email,
            phone: input.contact.phone,
          },
          fareBreakdown: {
            subtotal: subtotalDoc,
            taxRate: zeroDoc,
            taxAmount: zeroDoc,
            discount: zeroDoc,
            total: subtotalDoc,
          },
          totalFare: subtotalDoc,
          currency: "BDT",
          holdExpiresAt: heldUntil,
          activePaymentId: null,
          successfulPaymentId: null,
          idempotencyKey,
          idempotencyPayloadHash: payloadHash,
          version: 0,
          confirmedAt: null,
          paidAt: null,
          cancelledAt: null,
          cancellation: null,
          createdAt: attemptNow,
          updatedAt: attemptNow,
        };

        await bookingsCollection.insertOne(doc, { session });

        await recordBookingEvent(session, {
          bookingId,
          type: "created",
          fromStatus: null,
          toStatus: "held",
          actor: { type: "user", userId },
          metadata: { pnr, seatCount: seatIds.length },
        });
        await recordBookingEvent(session, {
          bookingId,
          type: "seats_held",
          fromStatus: "held",
          toStatus: "held",
          actor: { type: "user", userId },
          metadata: { seatIds: seatIds.map((id) => id.toString()) },
        });

        return doc;
      });

      const [seatMap] = await Promise.all([seatDtosForBookings([created])]);
      return {
        booking: serializeBooking(created, seatMap.get(created._id.toString()) ?? []),
        replay: false,
      };
    } catch (error) {
      if (isPnrDuplicateKey(error)) {
        lastPnrError = error;
        continue;
      }
      if (isIdempotencyDuplicateKey(error)) {
        const raced = await bookingsCollection.findOne({ userId, idempotencyKey });
        if (raced && raced.idempotencyPayloadHash === payloadHash) {
          const [seatMap] = await Promise.all([seatDtosForBookings([raced])]);
          return {
            booking: serializeBooking(raced, seatMap.get(raced._id.toString()) ?? []),
            replay: true,
          };
        }
        if (raced) {
          throw new AppError(
            "IDEMPOTENCY_KEY_REUSED",
            "This Idempotency-Key was already used with a different booking payload.",
          );
        }
      }
      if (isActiveHoldDuplicateKey(error)) {
        throw new AppError(
          "ACTIVE_HOLD_EXISTS",
          "You already have an active hold. Release it before booking again.",
        );
      }
      throw error;
    }
  }

  void lastPnrError;
  throw new AppError(
    "PNR_GENERATION_FAILED",
    "Could not generate a unique booking reference; please retry.",
  );
}

export interface BookingSummaryDto {
  id: string;
  pnr: string;
  status: string;
  paymentStatus: string;
  journey: BookingJourneyDto;
  totalFare: string;
  currency: string;
  holdExpiresAt: string | null;
  holdSecondsRemaining: number | null;
  departureTime: string;
  createdAt: string;
}

export async function listBookings(ctx: AuthContext, query: ListBookingsQuery) {
  const userId = ownerObjectId(ctx);
  await expireDueHoldsForUser(userId);

  const filter: Filter<BookingDoc> = { userId };
  if (query.status) filter.status = query.status;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.upcoming) filter["journey.departureTime"] = { $gt: new Date() };

  const skip = (query.page - 1) * query.limit;
  const [total, docs] = await Promise.all([
    bookingsCollection.countDocuments(filter),
    bookingsCollection
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
  ]);

  const now = new Date();
  const items: BookingSummaryDto[] = docs.map((doc) => {
    const full = serializeBooking(doc, [], now);
    return {
      id: full.id,
      pnr: full.pnr,
      status: full.status,
      paymentStatus: full.paymentStatus,
      journey: full.journey,
      totalFare: full.totalFare,
      currency: full.currency,
      holdExpiresAt: full.holdExpiresAt,
      holdSecondsRemaining: full.holdSecondsRemaining,
      departureTime: full.journey.departureTime,
      createdAt: full.createdAt,
    };
  });

  return { items, total, page: query.page, limit: query.limit };
}

async function reloadBooking(id: ObjectId): Promise<BookingDoc> {
  const doc = await bookingsCollection.findOne({ _id: id });
  if (!doc) throw notFound("Booking not found.");
  return doc;
}

export async function getBookingDetail(
  ctx: AuthContext,
  rawId: string,
): Promise<BookingDetailDto> {
  const visible = await loadVisibleBooking(rawId, ctx);
  let booking = visible.booking;
  if (booking.status === "held") {
    await expireBookingIfDue(booking._id, new Date(), { type: "system" });
    booking = await reloadBooking(booking._id);
  }
  const [seatMap] = await Promise.all([seatDtosForBookings([booking])]);
  return serializeDetail(booking, seatMap.get(booking._id.toString()) ?? [], new Date());
}

type BookingActor = { type: "user" | "admin" | "system"; userId?: ObjectId };

/**
 * Shared held → cancelled transition (release, passenger cancel, admin
 * override, schedule-cancel fan-out): conditional status update, interval
 * pull, quota decrement, and one `cancelled` event — optionally an
 * `audit_logs` row for admin overrides — in a single transaction.
 */
async function transitionHeldToCancelled(params: {
  booking: BookingDoc;
  cancellation: CancellationDoc;
  actor: BookingActor;
  auditActor?: AuditActor | null;
}): Promise<boolean> {
  const { booking, cancellation } = params;
  const now = new Date();
  return withTransaction(async (session) => {
    const updated = await bookingsCollection.updateOne(
      { _id: booking._id, status: "held" },
      {
        $set: {
          status: "cancelled",
          cancelledAt: now,
          cancellation,
          updatedAt: now,
        },
        $inc: { version: 1 },
      },
      { session },
    );
    if (updated.modifiedCount !== 1) return false;
    await releaseBookingIntervals({
      scheduleId: booking.scheduleId,
      bookingId: booking._id,
      session,
    });
    await decrementHeldQuota(session, booking.userId, booking.scheduleId);
    await recordBookingEvent(session, {
      bookingId: booking._id,
      type: "cancelled",
      fromStatus: "held",
      toStatus: "cancelled",
      actor: params.actor,
      reason: cancellation.reason,
    });
    if (params.auditActor) {
      await writeAuditLog(
        {
          ...params.auditActor,
          action: "booking.override",
          entityType: "booking",
          entityId: booking._id,
          before: { status: "held", paymentStatus: booking.paymentStatus },
          after: { status: "cancelled", paymentStatus: booking.paymentStatus },
          reason: cancellation.reason,
        },
        session,
      );
    }
    return true;
  });
}

/**
 * Shared confirmed → cancelled transition with refund-policy recording.
 * Refund execution itself (refunds row + outbox job) lands with the payment
 * stage; this records the obligation inputs on the booking.
 */
async function transitionConfirmedToCancelled(params: {
  booking: BookingDoc;
  cancellation: CancellationDoc;
  paymentStatusAfter: BookingDoc["paymentStatus"];
  refundPaisa: bigint;
  actor: BookingActor;
  auditActor?: AuditActor | null;
}): Promise<boolean> {
  const { booking, cancellation } = params;
  const now = new Date();
  return withTransaction(async (session) => {
    const updated = await bookingsCollection.updateOne(
      { _id: booking._id, status: "confirmed" },
      {
        $set: {
          status: "cancelled",
          paymentStatus: params.paymentStatusAfter,
          cancelledAt: now,
          cancellation,
          updatedAt: now,
        },
        $inc: { version: 1 },
      },
      { session },
    );
    if (updated.modifiedCount !== 1) return false;
    await releaseBookingIntervals({
      scheduleId: booking.scheduleId,
      bookingId: booking._id,
      session,
    });
    await decrementConfirmedQuota(session, booking.userId, booking.scheduleId);
    await recordBookingEvent(session, {
      bookingId: booking._id,
      type: "cancelled",
      fromStatus: "confirmed",
      toStatus: "cancelled",
      actor: params.actor,
      reason: cancellation.reason,
      metadata: {
        refundPolicy: cancellation.refundPolicy,
        refundAmount: minorToDecimal(params.refundPaisa),
      },
    });
    if (cancellation.refundId) {
      await recordBookingEvent(session, {
        bookingId: booking._id,
        type: "refund_queued",
        fromStatus: "cancelled",
        toStatus: "cancelled",
        actor: params.actor,
        metadata: {
          refundId: cancellation.refundId.toString(),
          amount: minorToDecimal(params.refundPaisa),
        },
      });
    }
    if (params.auditActor) {
      await writeAuditLog(
        {
          ...params.auditActor,
          action: "booking.override",
          entityType: "booking",
          entityId: booking._id,
          before: { status: "confirmed", paymentStatus: booking.paymentStatus },
          after: {
            status: "cancelled",
            paymentStatus: params.paymentStatusAfter,
            refundPolicy: cancellation.refundPolicy,
            refundAmount: minorToDecimal(params.refundPaisa),
          },
          reason: cancellation.reason,
        },
        session,
      );
    }
    return true;
  });
}

export interface ReleaseHoldResult {
  bookingId: string;
  status: string;
  paymentStatus: string;
  releasedSeatIds: string[];
  releasedAt: string | null;
}

export async function releaseHold(
  ctx: AuthContext,
  rawId: string,
  requestId?: string,
): Promise<ReleaseHoldResult> {
  const visible = await loadVisibleBooking(rawId, ctx);
  let booking = visible.booking;

  if (booking.status === "held") {
    const expired = await expireBookingIfDue(booking._id, new Date(), {
      type: visible.isOwner ? "user" : "admin",
      userId: ownerObjectId(ctx),
    });
    if (expired) {
      throw new AppError("BOOKING_EXPIRED", "This booking's hold has expired.");
    }
    booking = await reloadBooking(booking._id);
  }

  if (booking.status === "cancelled") {
    return {
      bookingId: booking._id.toString(),
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      releasedSeatIds: [],
      releasedAt: booking.cancelledAt ? toIsoString(booking.cancelledAt) : null,
    };
  }
  if (booking.status === "confirmed") {
    throw new AppError(
      "BOOKING_NOT_HELD",
      "This booking is confirmed; use cancellation instead of releasing the hold.",
    );
  }
  if (booking.status === "expired") {
    throw new AppError("BOOKING_EXPIRED", "This booking's hold has expired.");
  }

  const userId = ownerObjectId(ctx);
  const now = new Date();
  const cancellation: CancellationDoc = {
    reason: "hold_released",
    requestedBy: userId,
    refundPolicy: REFUND_NONE_POLICY,
    refundAmount: Decimal128.fromString("0.00"),
    refundId: null,
    override: !visible.isOwner,
  };

  const released = await transitionHeldToCancelled({
    booking,
    cancellation,
    actor: visible.isOwner ? { type: "user", userId } : { type: "admin", userId },
    auditActor: visible.isOwner
      ? null
      : {
          actorId: ctx.userId,
          actorRole: ctx.role,
          requestId: requestId ?? "unknown",
        },
  });

  if (!released) {
    const current = await reloadBooking(booking._id);
    if (current.status === "cancelled") {
      return {
        bookingId: current._id.toString(),
        status: current.status,
        paymentStatus: current.paymentStatus,
        releasedSeatIds: [],
        releasedAt: current.cancelledAt ? toIsoString(current.cancelledAt) : null,
      };
    }
    if (current.status === "expired") {
      throw new AppError("BOOKING_EXPIRED", "This booking's hold has expired.");
    }
    throw new AppError("BOOKING_NOT_HELD", "Booking is not in the held state.");
  }

  return {
    bookingId: booking._id.toString(),
    status: "cancelled",
    paymentStatus: booking.paymentStatus,
    releasedSeatIds: booking.seatIds.map((id) => id.toString()),
    releasedAt: now.toISOString(),
  };
}

export interface CancelBookingResult {
  id: string;
  status: string;
  paymentStatus: string;
  cancelledAt: string | null;
  refund: {
    refundId: string | null;
    amount: string;
    currency: string;
    policy: string;
    status: string;
    expectedBy: string;
  } | null;
}

function cancelResultFromDoc(doc: BookingDoc): CancelBookingResult {
  const cancellation = doc.cancellation;
  const hasRefund =
    cancellation !== null &&
    decimal128ToMinor(cancellation.refundAmount) > BigInt(0);
  return {
    id: doc._id.toString(),
    status: doc.status,
    paymentStatus: doc.paymentStatus,
    cancelledAt: doc.cancelledAt ? toIsoString(doc.cancelledAt) : null,
    refund:
      cancellation && hasRefund
        ? {
            refundId: cancellation.refundId?.toString() ?? null,
            amount: moneyString(cancellation.refundAmount),
            currency: doc.currency,
            policy: cancellation.refundPolicy,
            status: doc.paymentStatus === "refunded" ? "refunded" : "pending",
            expectedBy: doc.cancelledAt
              ? new Date(new Date(doc.cancelledAt).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
              : new Date().toISOString(),
          }
        : null,
  };
}

export async function cancelBooking(
  ctx: AuthContext,
  rawId: string,
  input: CancelBookingInput,
  requestId?: string,
): Promise<CancelBookingResult> {
  const visible = await loadVisibleBooking(rawId, ctx);
  let booking = visible.booking;
  const userId = ownerObjectId(ctx);

  if (!visible.isOwner) {
    await assertDbAdmin(ctx);
    if (input.override !== true) {
      throw new AppError(
        "FORBIDDEN",
        "Cancelling another passenger's booking requires override: true.",
      );
    }
    if (!input.reason || input.reason.trim().length < 3) {
      throw new AppError("REASON_REQUIRED", "An admin cancellation requires a reason.", [
        {
          path: "reason",
          code: "required",
          message: "Give a reason of at least 3 characters.",
        },
      ]);
    }
  } else if (input.override === true || input.refundAmount !== undefined) {
    throw new AppError(
      "FORBIDDEN",
      "override and refundAmount are admin-only fields.",
    );
  }

  if (booking.status === "held") {
    await expireBookingIfDue(booking._id, new Date(), {
      type: visible.isOwner ? "user" : "admin",
      userId,
    });
    booking = await reloadBooking(booking._id);
  }

  if (booking.status === "cancelled" || booking.status === "expired") {
    return cancelResultFromDoc(booking);
  }

  const now = new Date();

  if (booking.status === "held") {
    const cancellation: CancellationDoc = {
      reason: input.reason?.trim() || "cancelled_by_passenger",
      requestedBy: userId,
      refundPolicy: REFUND_NONE_POLICY,
      refundAmount: Decimal128.fromString("0.00"),
      refundId: null,
      override: !visible.isOwner,
    };
    const done = await transitionHeldToCancelled({
      booking,
      cancellation,
      actor: visible.isOwner ? { type: "user", userId } : { type: "admin", userId },
      auditActor: visible.isOwner
        ? null
        : { actorId: ctx.userId, actorRole: ctx.role, requestId: requestId ?? "unknown" },
    });
    if (!done) {
      return cancelResultFromDoc(await reloadBooking(booking._id));
    }
    return cancelResultFromDoc({ ...booking, status: "cancelled", paymentStatus: booking.paymentStatus, cancelledAt: now, cancellation });
  }

  // confirmed
  const totalPaisa = decimal128ToMinor(booking.totalFare);
  let refundPaisa: bigint;
  let policy: string;

  if (!visible.isOwner) {
    // Admin override.
    if (input.refundAmount !== undefined) {
      refundPaisa = parseRefundAmountPaisa(input.refundAmount);
      if (refundPaisa < BigInt(0) || refundPaisa > totalPaisa) {
        throw new AppError(
          "REFUND_EXCEEDS_CAPTURED",
          "Refund amount exceeds the captured amount.",
          [
            {
              path: "refundAmount",
              code: "invalid_value",
              message: "refundAmount cannot exceed the amount paid.",
            },
          ],
        );
      }
    } else {
      try {
        refundPaisa = computePassengerRefund({
          departureTime: new Date(booking.journey.departureTime),
          now,
          totalPaisa,
        }).refundPaisa;
      } catch (error) {
        if (error instanceof AppError && error.code === "AFTER_DEPARTURE") {
          refundPaisa = totalPaisa;
        } else {
          throw error;
        }
      }
    }
    policy = REFUND_ADMIN_OVERRIDE_POLICY;
  } else {
    const policyResult = computePassengerRefund({
      departureTime: new Date(booking.journey.departureTime),
      now,
      totalPaisa,
    });
    refundPaisa = policyResult.refundPaisa;
    policy = policyResult.policy;
  }

  const refundDoc = Decimal128.fromString(minorToDecimal(refundPaisa));
  const refundId = refundPaisa > BigInt(0) ? new ObjectId() : null;
  const paymentStatusAfter = refundPaisa === BigInt(0) ? "refunded" : "refund_pending";
  const cancellation: CancellationDoc = {
    reason: input.reason?.trim() || "cancelled_by_passenger",
    requestedBy: userId,
    refundPolicy: policy,
    refundAmount: refundDoc,
    refundId,
    override: !visible.isOwner,
  };

  const done = await transitionConfirmedToCancelled({
    booking,
    cancellation,
    paymentStatusAfter,
    refundPaisa,
    actor: visible.isOwner ? { type: "user", userId } : { type: "admin", userId },
    auditActor: visible.isOwner
      ? null
      : { actorId: ctx.userId, actorRole: ctx.role, requestId: requestId ?? "unknown" },
  });

  if (!done) {
    return cancelResultFromDoc(await reloadBooking(booking._id));
  }
  return cancelResultFromDoc({
    ...booking,
    status: "cancelled",
    paymentStatus: paymentStatusAfter,
    cancelledAt: now,
    cancellation,
  });
}

// ---------------------------------------------------------------------------
// Schedule-cancellation fan-out (BE-019) and admin booking queries (ADM-005)
// ---------------------------------------------------------------------------

export interface ScheduleFanoutResult {
  heldCancelled: number;
  confirmedCancelled: number;
  expired: number;
  refundsQueued: number;
}

export const SCHEDULE_CANCELLED_POLICY = "schedule_cancelled";

/**
 * Cancels every non-terminal booking on a schedule after the schedule
 * itself has been cancelled: live holds release their seats, confirmed
 * bookings cancel at a 100% refund (api-specification §17.6), due holds
 * expire through the lazy routine. Runs in bounded passes so a booking
 * created concurrently with the cancellation is picked up on a later pass.
 * Refund execution/outbox enqueue lands with the payment stage.
 */
export async function cancelBookingsForSchedule(
  scheduleId: ObjectId,
  adminUserId: ObjectId,
): Promise<ScheduleFanoutResult> {
  const counts: ScheduleFanoutResult = {
    heldCancelled: 0,
    confirmedCancelled: 0,
    expired: 0,
    refundsQueued: 0,
  };
  const actor: BookingActor = { type: "admin", userId: adminUserId };

  for (let pass = 0; pass < 3; pass += 1) {
    const candidates = await bookingsCollection
      .find(
        { scheduleId, status: { $in: ["held", "confirmed"] } },
        { projection: { _id: 1 } },
      )
      .limit(200)
      .toArray();
    if (candidates.length === 0) break;

    for (const candidate of candidates) {
      const booking = await bookingsCollection.findOne({ _id: candidate._id });
      if (!booking) continue;

      if (booking.status === "held") {
        const expired = await expireBookingIfDue(booking._id, new Date(), actor);
        if (expired) {
          counts.expired += 1;
          continue;
        }
        const current = await reloadBooking(booking._id);
        if (current.status !== "held") continue;
        const cancellation: CancellationDoc = {
          reason: "schedule_cancelled",
          requestedBy: adminUserId,
          refundPolicy: REFUND_NONE_POLICY,
          refundAmount: Decimal128.fromString("0.00"),
          refundId: null,
          override: true,
        };
        if (await transitionHeldToCancelled({ booking: current, cancellation, actor })) {
          counts.heldCancelled += 1;
        }
      } else if (booking.status === "confirmed") {
        const refundPaisa = decimal128ToMinor(booking.totalFare);
        const cancellation: CancellationDoc = {
          reason: "schedule_cancelled",
          requestedBy: adminUserId,
          refundPolicy: SCHEDULE_CANCELLED_POLICY,
          refundAmount: booking.totalFare,
          refundId: refundPaisa > BigInt(0) ? new ObjectId() : null,
          override: true,
        };
        const done = await transitionConfirmedToCancelled({
          booking,
          cancellation,
          paymentStatusAfter: refundPaisa === BigInt(0) ? "refunded" : "refund_pending",
          refundPaisa,
          actor,
        });
        if (done) {
          counts.confirmedCancelled += 1;
          if (refundPaisa > BigInt(0)) counts.refundsQueued += 1;
        }
      }
    }
  }

  return counts;
}

export interface AdminBookingListQuery {
  pnr?: string;
  status?: BookingDoc["status"];
  paymentStatus?: BookingDoc["paymentStatus"];
  scheduleId?: string;
  userId?: string;
  from?: string;
  to?: string;
  page: number;
  limit: number;
}

export interface AdminBookingSummaryDto extends BookingSummaryDto {
  userId: string;
  contact: { name: string; email: string; phone: string };
  passengerCount: number;
  seatNumbers: string[];
}

export async function listAdminBookings(query: AdminBookingListQuery) {
  const filter: Filter<BookingDoc> = {};
  if (query.pnr) filter.pnr = query.pnr;
  if (query.status) filter.status = query.status;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.scheduleId) filter.scheduleId = new ObjectId(query.scheduleId);
  if (query.userId) filter.userId = new ObjectId(query.userId);
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(`${query.from}T00:00:00.000Z`);
    if (query.to) filter.createdAt.$lte = new Date(`${query.to}T23:59:59.999Z`);
  }

  const skip = (query.page - 1) * query.limit;
  const [total, docs] = await Promise.all([
    bookingsCollection.countDocuments(filter),
    bookingsCollection
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
  ]);

  const seatMap = await seatDtosForBookings(docs);
  const now = new Date();
  const items: AdminBookingSummaryDto[] = docs.map((doc) => {
    const full = serializeBooking(doc, [], now);
    const seats = seatMap.get(doc._id.toString()) ?? [];
    return {
      id: full.id,
      userId: full.userId,
      pnr: full.pnr,
      status: full.status,
      paymentStatus: full.paymentStatus,
      journey: full.journey,
      totalFare: full.totalFare,
      currency: full.currency,
      holdExpiresAt: full.holdExpiresAt,
      holdSecondsRemaining: full.holdSecondsRemaining,
      departureTime: full.journey.departureTime,
      createdAt: full.createdAt,
      contact: doc.contact,
      passengerCount: doc.passengers.length,
      seatNumbers: seats.map((seat) => `${seat.coachCode} ${seat.seatNumber}`.trim()),
    };
  });

  return { items, total, page: query.page, limit: query.limit };
}

export interface AdminBookingEventDto {
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  actorType: string;
  actorUserId: string | null;
  reason: string | null;
  createdAt: string;
}

export interface AdminBookingDetailDto extends BookingDetailDto {
  events: AdminBookingEventDto[];
}

export async function getAdminBookingDetail(
  rawId: string,
): Promise<AdminBookingDetailDto> {
  const id = tryParseObjectId(rawId);
  if (!id) throw notFound("Booking not found.");
  let booking = await bookingsCollection.findOne({ _id: id });
  if (!booking) throw notFound("Booking not found.");
  if (booking.status === "held") {
    await expireBookingIfDue(booking._id, new Date(), { type: "system" });
    booking = await reloadBooking(booking._id);
  }
  const [seatMap] = await Promise.all([seatDtosForBookings([booking])]);
  const detail = serializeDetail(booking, seatMap.get(booking._id.toString()) ?? [], new Date());
  const events = await db
    .collection("booking_events")
    .find({ bookingId: booking._id })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
  return {
    ...detail,
    events: events.map((event: any) => ({
      type: event.type,
      fromStatus: event.fromStatus ?? null,
      toStatus: event.toStatus ?? null,
      actorType: event.actor?.type ?? "system",
      actorUserId: event.actor?.userId?.toString() ?? null,
      reason: event.reason ?? null,
      createdAt: toIsoString(event.createdAt),
    })),
  };
}
