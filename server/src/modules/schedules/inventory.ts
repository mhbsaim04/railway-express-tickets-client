import { ObjectId, type ClientSession } from "mongodb";
import {
  coachesCollection,
  seatsCollection,
  type SeatDoc,
} from "../catalog/types.ts";
import { seatInventoryCollection } from "./types.ts";

export interface SeedResult {
  seatsExpected: number;
  seatsPresent: number;
  created: number;
}

/** Physical seats of a train's active coaches (active seats only). */
async function expectedSeats(
  trainId: ObjectId,
  session?: ClientSession,
): Promise<SeatDoc[]> {
  const coaches = await coachesCollection
    .find(
      { trainId, active: { $ne: false } },
      { session, projection: { _id: 1 } },
    )
    .toArray();
  if (coaches.length === 0) return [];
  const coachIds = coaches.map((coach) => coach._id);
  return seatsCollection
    .find(
      { trainId, coachId: { $in: coachIds }, active: { $ne: false } },
      { session },
    )
    .toArray();
}

/**
 * Idempotently seeds one `seat_inventory` document per expected seat for a
 * schedule. Existing documents (and their intervals) are never touched;
 * missing ones are inserted with `$setOnInsert` upserts keyed by
 * `(scheduleId, seatId)`. Safe to call inside or outside a transaction.
 */
export async function seedScheduleInventory(
  scheduleId: ObjectId,
  trainId: ObjectId,
  session?: ClientSession,
): Promise<SeedResult> {
  const seats = await expectedSeats(trainId, session);
  const expected = seats.length;
  if (expected === 0) return { seatsExpected: 0, seatsPresent: 0, created: 0 };

  const existing = await seatInventoryCollection
    .find(
      { scheduleId, seatId: { $in: seats.map((seat) => seat._id) } },
      { session, projection: { seatId: 1 } },
    )
    .toArray();
  const existingIds = new Set(existing.map((doc) => doc.seatId.toString()));
  const missing = seats.filter((seat) => !existingIds.has(seat._id.toString()));

  if (missing.length > 0) {
    const now = new Date();

    await seatInventoryCollection.bulkWrite(
      missing.map((seat) => {
        return {
          updateOne: {
            filter: { scheduleId, seatId: seat._id },
            update: {
              $setOnInsert: {
                _id: new ObjectId(),
                scheduleId,
                seatId: seat._id,
                trainId,
                coachId: seat.coachId,
                class: seat.class,
                intervals: [],
                version: 0,
                createdAt: now,
                updatedAt: now,
              },
            },
            upsert: true,
          },
        };
      }),
      { session, ordered: false },
    );
  }

  const present = await seatInventoryCollection.countDocuments(
    { scheduleId, seatId: { $in: seats.map((seat) => seat._id) } },
    { session },
  );

  return { seatsExpected: expected, seatsPresent: present, created: missing.length };
}
