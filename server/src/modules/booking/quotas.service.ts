import { ObjectId, type ClientSession } from "mongodb";
import { AppError } from "../../lib/errors.ts";
import { bookingQuotasCollection } from "./types.ts";

/**
 * Per-user/per-schedule quotas (BR14): at most 2 bookings (held + confirmed)
 * per user per schedule. The counter document is upserted idempotently
 * outside the booking transaction, then incremented conditionally inside it.
 */

export async function ensureQuotaDoc(
  userId: ObjectId,
  scheduleId: ObjectId,
): Promise<ObjectId> {
  const now = new Date();
  try {
    const result = await bookingQuotasCollection.findOneAndUpdate(
      { userId, scheduleId },
      {
        $setOnInsert: {
          _id: new ObjectId(),
          userId,
          scheduleId,
          heldCount: 0,
          confirmedCount: 0,
          version: 0,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    return result!._id;
  } catch (error) {
    // Concurrent upserts can race on the unique index; the winner's
    // document is the shared quota row.
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000) {
      const existing = await bookingQuotasCollection.findOne({ userId, scheduleId });
      if (existing) return existing._id;
    }
    throw error;
  }
}

/** Transactional +1 held, only while held+confirmed < 2. */
export async function incrementHeldQuota(
  session: ClientSession,
  userId: ObjectId,
  scheduleId: ObjectId,
): Promise<void> {
  const updated = await bookingQuotasCollection.findOneAndUpdate(
    {
      userId,
      scheduleId,
      $expr: { $lt: [{ $add: ["$heldCount", "$confirmedCount"] }, 2] },
    },
    { $inc: { heldCount: 1, version: 1 }, $set: { updatedAt: new Date() } },
    { returnDocument: "after", session },
  );
  if (!updated) {
    throw new AppError(
      "BOOKING_LIMIT_REACHED",
      "You already have 2 bookings on this schedule.",
      [
        {
          path: "scheduleId",
          code: "quota_exceeded",
          message: "At most 2 bookings per passenger per schedule.",
        },
      ],
    );
  }
}

export async function decrementHeldQuota(
  session: ClientSession,
  userId: ObjectId,
  scheduleId: ObjectId,
): Promise<void> {
  await bookingQuotasCollection.updateOne(
    { userId, scheduleId, heldCount: { $gt: 0 } },
    { $inc: { heldCount: -1, version: 1 }, $set: { updatedAt: new Date() } },
    { session },
  );
}

export async function decrementConfirmedQuota(
  session: ClientSession,
  userId: ObjectId,
  scheduleId: ObjectId,
): Promise<void> {
  await bookingQuotasCollection.updateOne(
    { userId, scheduleId, confirmedCount: { $gt: 0 } },
    { $inc: { confirmedCount: -1, version: 1 }, $set: { updatedAt: new Date() } },
    { session },
  );
}

export async function moveHeldToConfirmed(
  session: ClientSession,
  userId: ObjectId,
  scheduleId: ObjectId,
): Promise<void> {
  await bookingQuotasCollection.updateOne(
    { userId, scheduleId, heldCount: { $gt: 0 } },
    {
      $inc: { heldCount: -1, confirmedCount: 1, version: 1 },
      $set: { updatedAt: new Date() },
    },
    { session },
  );
}
