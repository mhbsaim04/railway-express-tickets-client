import { ObjectId, type ClientSession } from "mongodb";
import { seatInventoryCollection } from "../schedules/types.ts";

/**
 * Atomic seat-interval primitives (database design §7). Every write is a
 * conditional update on the single `seat_inventory` document for the seat,
 * so concurrent acquisitions serialize on that document — there is no
 * query-then-insert overlap check anywhere.
 */

export interface AcquireParams {
  scheduleId: ObjectId;
  seatId: ObjectId;
  bookingId: ObjectId;
  fromIdx: number;
  toIdx: number;
  heldUntil: Date;
  now: Date;
  session: ClientSession;
}

/**
 * Appends a `held` interval only when no overlapping live interval exists.
 * Returns the updated document, or `null` when the seat is unavailable for
 * the segment. A missing document also returns `null`; callers distinguish
 * it (fault) from a conflict by checking existence.
 */
export async function acquireSeatInterval(params: AcquireParams) {
  return seatInventoryCollection.findOneAndUpdate(
    {
      scheduleId: params.scheduleId,
      seatId: params.seatId,
      intervals: {
        $not: {
          $elemMatch: {
            fromIdx: { $lt: params.toIdx },
            toIdx: { $gt: params.fromIdx },
            $or: [
              { status: "confirmed" },
              { status: "held", heldUntil: { $gt: params.now } },
            ],
          },
        },
      },
    },
    {
      $push: {
        intervals: {
          bookingId: params.bookingId,
          paymentId: null,
          fromIdx: params.fromIdx,
          toIdx: params.toIdx,
          status: "held",
          heldUntil: params.heldUntil,
          createdAt: params.now,
          confirmedAt: null,
        },
      },
      $inc: { version: 1 },
      $set: { updatedAt: params.now },
    },
    { returnDocument: "after", session: params.session },
  );
}

export interface ConfirmParams {
  scheduleId: ObjectId;
  bookingId: ObjectId;
  paymentId: ObjectId;
  expectedSeats: number;
  now: Date;
  session: ClientSession;
}

/**
 * Promotes every live held interval of a booking to `confirmed`. Returns
 * false when not all expected intervals were held-and-live (caller must
 * abort its transaction in that case).
 */
export async function confirmBookingSeats(params: ConfirmParams): Promise<boolean> {
  const result = await seatInventoryCollection.updateMany(
    {
      scheduleId: params.scheduleId,
      intervals: {
        $elemMatch: {
          bookingId: params.bookingId,
          status: "held",
          heldUntil: { $gt: params.now },
        },
      },
    },
    {
      $set: {
        "intervals.$.status": "confirmed",
        "intervals.$.heldUntil": null,
        "intervals.$.confirmedAt": params.now,
        "intervals.$.paymentId": params.paymentId,
        updatedAt: params.now,
      },
      $inc: { version: 1 },
    },
    { session: params.session },
  );
  return result.matchedCount === params.expectedSeats && result.modifiedCount === params.expectedSeats;
}

/**
 * Pulls a booking's intervals from seat inventory. With `onlyHeld`, only
 * still-held intervals are removed (expiry path: confirmed intervals of the
 * same booking are impossible, but the guard keeps the primitive honest).
 */
export async function releaseBookingIntervals(params: {
  scheduleId: ObjectId;
  bookingId: ObjectId;
  session: ClientSession;
  onlyHeld?: boolean;
}): Promise<number> {
  const pull: Record<string, unknown> = { bookingId: params.bookingId };
  if (params.onlyHeld) pull.status = "held";
  const result = await seatInventoryCollection.updateMany(
    { scheduleId: params.scheduleId, "intervals.bookingId": params.bookingId },
    { $pull: { intervals: pull }, $inc: { version: 1 } },
    { session: params.session },
  );
  return result.modifiedCount;
}
