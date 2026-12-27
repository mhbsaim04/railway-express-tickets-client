import { ObjectId } from "mongodb";
import { withTransaction } from "../../db/transaction.ts";
import { bookingsCollection, type BookingEventDoc } from "./types.ts";
import { releaseBookingIntervals } from "./inventory.service.ts";
import { decrementHeldQuota } from "./quotas.service.ts";
import { recordBookingEvent } from "./events.service.ts";

/**
 * Lazy expiry (database design §7.5) — the authoritative TTL mechanism.
 * Every read/confirm path may call these helpers; the conditional status
 * update makes concurrent expiry a no-op for the loser.
 */

export async function expireBookingIfDue(
  bookingId: ObjectId,
  now: Date = new Date(),
  actor: BookingEventDoc["actor"] = { type: "system" },
): Promise<boolean> {
  return withTransaction(async (session) => {
    const booking = await bookingsCollection.findOne(
      { _id: bookingId },
      { session, projection: { _id: 1, scheduleId: 1, userId: 1, status: 1, holdExpiresAt: 1 } },
    );
    if (
      !booking ||
      booking.status !== "held" ||
      !booking.holdExpiresAt ||
      new Date(booking.holdExpiresAt).getTime() > now.getTime()
    ) {
      return false;
    }

    const updated = await bookingsCollection.updateOne(
      { _id: bookingId, status: "held", holdExpiresAt: { $lte: now } },
      {
        $set: { status: "expired", updatedAt: now },
        $inc: { version: 1 },
      },
      { session },
    );
    if (updated.modifiedCount !== 1) return false;

    await releaseBookingIntervals({
      scheduleId: booking.scheduleId,
      bookingId,
      session,
      onlyHeld: true,
    });
    await decrementHeldQuota(session, booking.userId, booking.scheduleId);
    await recordBookingEvent(session, {
      bookingId,
      type: "expired",
      fromStatus: "held",
      toStatus: "expired",
      actor,
      reason: "hold_expired",
    });
    return true;
  });
}

/**
 * Persists expiry for every due hold of one user. Called at the start of
 * booking creation (BR13 check) and booking reads, so expired holds never
 * block a new booking and never display as held.
 */
export async function expireDueHoldsForUser(
  userId: ObjectId,
  now: Date = new Date(),
): Promise<number> {
  const due = await bookingsCollection
    .find(
      { userId, status: "held", holdExpiresAt: { $lte: now } },
      { projection: { _id: 1 } },
    )
    .limit(10)
    .toArray();
  let expired = 0;
  for (const doc of due) {
    if (await expireBookingIfDue(doc._id, now)) expired += 1;
  }
  return expired;
}

export interface SweepResult {
  scanned: number;
  expired: number;
}

/** Bounded sweeper pass; each candidate goes through the same lazy routine. */
export async function sweepExpiredHolds(
  limit = 100,
  now: Date = new Date(),
): Promise<SweepResult> {
  const bounded = Math.max(1, Math.min(500, Math.trunc(limit) || 100));
  const candidates = await bookingsCollection
    .find({ status: "held", holdExpiresAt: { $lte: now } })
    .sort({ holdExpiresAt: 1 })
    .limit(bounded)
    .toArray();
  let expired = 0;
  for (const doc of candidates) {
    if (await expireBookingIfDue(doc._id, now)) expired += 1;
  }
  return { scanned: candidates.length, expired };
}
