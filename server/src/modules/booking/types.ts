import { Decimal128, ObjectId } from "mongodb";
import { db } from "../../config/db.ts";
import { decimal128ToString } from "../../lib/money.ts";
import type { SeatClass } from "../catalog/types.ts";
import { toIsoString } from "../catalog/types.ts";

export type BookingStatus = "held" | "confirmed" | "cancelled" | "expired";
export type PaymentSummaryStatus =
  | "pending"
  | "paid"
  | "refund_pending"
  | "refunded"
  | "partially_refunded";

export const BOOKING_STATUSES = [
  "held",
  "confirmed",
  "cancelled",
  "expired",
] as const;
export const PAYMENT_SUMMARY_STATUSES = [
  "pending",
  "paid",
  "refund_pending",
  "refunded",
  "partially_refunded",
] as const;

export type Gender = "male" | "female" | "other";
export type IdType = "nid" | "passport" | "birth_registration";

export interface JourneySnapshot {
  trainId: ObjectId;
  trainNumber: string;
  trainName: string;
  operator: string;
  routeId: ObjectId;
  routeName: string;
  originStationId: ObjectId;
  originCode: string;
  originName: string;
  destinationStationId: ObjectId;
  destinationCode: string;
  destinationName: string;
  fromIdx: number;
  toIdx: number;
  /** Segment departure instant (schedule departure + origin offset). */
  departureTime: Date;
  /** Segment arrival instant (schedule departure + destination offset). */
  arrivalTime: Date;
  /** Dhaka service date, YYYY-MM-DD. */
  date: string;
  class: SeatClass;
}

export interface BookingSegmentDoc {
  seatId: ObjectId;
  fromIdx: number;
  toIdx: number;
  distanceKm: Decimal128;
  fare: Decimal128;
}

export interface PassengerDoc {
  passengerId: ObjectId;
  name: string;
  age: number;
  gender: Gender;
  idType: IdType;
  /** Stored in full; never returned unmasked by any endpoint. */
  idNumber: string;
  seatId: ObjectId;
  fare: Decimal128;
}

export interface FareBreakdownDoc {
  subtotal: Decimal128;
  taxRate: Decimal128;
  taxAmount: Decimal128;
  discount: Decimal128;
  total: Decimal128;
}

export interface CancellationDoc {
  reason: string;
  requestedBy: ObjectId;
  refundPolicy: string;
  refundAmount: Decimal128;
  refundId: ObjectId | null;
  override: boolean;
}

export interface BookingDoc {
  _id: ObjectId;
  pnr: string;
  userId: ObjectId;
  scheduleId: ObjectId;
  status: BookingStatus;
  paymentStatus: PaymentSummaryStatus;
  seatIds: ObjectId[];
  segments: BookingSegmentDoc[];
  passengers: PassengerDoc[];
  journey: JourneySnapshot;
  contact: { name: string; email: string; phone: string };
  fareBreakdown: FareBreakdownDoc;
  totalFare: Decimal128;
  currency: string;
  holdExpiresAt: Date | null;
  activePaymentId: ObjectId | null;
  successfulPaymentId: ObjectId | null;
  idempotencyKey: string;
  idempotencyPayloadHash: string;
  version: number;
  confirmedAt: Date | null;
  paidAt: Date | null;
  cancelledAt: Date | null;
  cancellation: CancellationDoc | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BookingQuotaDoc {
  _id: ObjectId;
  userId: ObjectId;
  scheduleId: ObjectId;
  heldCount: number;
  confirmedCount: number;
  version: number;
  updatedAt: Date;
}

export type BookingEventType =
  | "created"
  | "seats_held"
  | "confirmed"
  | "expired"
  | "cancelled"
  | "refund_queued"
  | "refunded";

export interface BookingEventDoc {
  _id: ObjectId;
  bookingId: ObjectId;
  type: BookingEventType;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus | null;
  actor: { type: "user" | "admin" | "system"; userId?: ObjectId };
  paymentId: ObjectId | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  dedupeKey: string;
  createdAt: Date;
}

export const bookingsCollection = db.collection<BookingDoc>("bookings");
export const bookingQuotasCollection =
  db.collection<BookingQuotaDoc>("booking_quotas");
export const bookingEventsCollection =
  db.collection<BookingEventDoc>("booking_events");

export function moneyString(value: Decimal128 | string): string {
  return decimal128ToString(value);
}

export { toIsoString };
