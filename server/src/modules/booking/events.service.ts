import { ObjectId, type ClientSession } from "mongodb";
import {
  bookingEventsCollection,
  type BookingEventDoc,
  type BookingEventType,
  type BookingStatus,
} from "./types.ts";

export interface RecordEventInput {
  bookingId: ObjectId;
  type: BookingEventType;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus | null;
  actor: BookingEventDoc["actor"];
  paymentId?: ObjectId | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Appends one `booking_events` row per transition. The dedupe key
 * (`booking:<id>:<type>`) is unique, so a replay or a lost race can never
 * write a second row for the same transition. Callers invoke this inside
 * the same transaction as the transition; transition guards (conditional
 * status updates) make duplicate keys unreachable on the happy path.
 */
export async function recordBookingEvent(
  session: ClientSession,
  input: RecordEventInput,
): Promise<void> {
  const doc: BookingEventDoc = {
    _id: new ObjectId(),
    bookingId: input.bookingId,
    type: input.type,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    actor: input.actor,
    paymentId: input.paymentId ?? null,
    reason: input.reason ?? null,
    metadata: input.metadata ?? null,
    dedupeKey: `booking:${input.bookingId.toString()}:${input.type}`,
    createdAt: new Date(),
  };
  await bookingEventsCollection.insertOne(doc, { session });
}
