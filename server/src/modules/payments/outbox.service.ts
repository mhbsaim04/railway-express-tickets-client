import { ObjectId, type ClientSession } from "mongodb";
import { outboxCollection, type OutboxType } from "./types.ts";

/**
 * Durable outbox enqueue (database design §8.4). Upsert by dedupeKey so
 * duplicate finalizations can never queue the same side effect twice.
 * Workers land with the ticket stage; rows written here are the durable
 * record that survives crashes.
 */
export async function enqueueOutbox(
  session: ClientSession | undefined,
  input: { type: OutboxType; dedupeKey: string; payload: Record<string, unknown> },
): Promise<void> {
  const now = new Date();
  await outboxCollection.updateOne(
    { dedupeKey: input.dedupeKey },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        type: input.type,
        dedupeKey: input.dedupeKey,
        payload: input.payload,
        status: "pending",
        attempts: 0,
        nextAttemptAt: now,
        lockedUntil: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true, session },
  );
}
