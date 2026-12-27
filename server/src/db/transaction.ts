import type { ClientSession } from "mongodb";
import { client } from "../config/db.ts";

const MAX_ATTEMPTS = 3;
const MAX_COMMIT_ATTEMPTS = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorLabel(error: unknown, label: string): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { hasErrorLabel?: unknown };
  if (typeof candidate.hasErrorLabel !== "function") return false;
  return (candidate.hasErrorLabel as (value: string) => boolean).call(
    candidate,
    label,
  );
}

/**
 * Runs `fn` inside a MongoDB transaction with snapshot reads and majority
 * writes. Transient transaction errors are retried with bounded attempts and
 * jitter; the callback receives the session so every write joins the
 * transaction. Business errors abort and propagate untouched.
 */
export async function withTransaction<T>(
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const session = client.startSession();

  try {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      session.startTransaction({
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      });

      try {
        const result = await fn(session);
        await commitWithRetry(session);
        return result;
      } catch (error) {
        if (session.inTransaction()) {
          await session.abortTransaction().catch(() => undefined);
        }

        const transient = errorLabel(error, "TransientTransactionError");
        if (transient && attempt < MAX_ATTEMPTS) {
          const jitter = 40 + Math.floor(Math.random() * 80) * attempt;
          await sleep(jitter);
          continue;
        }
        throw error;
      }
    }

    // Unreachable: the loop either returns or throws.
    throw new Error("Transaction retry attempts exhausted.");
  } finally {
    await session.endSession();
  }
}

async function commitWithRetry(session: ClientSession): Promise<void> {
  for (let attempt = 1; attempt <= MAX_COMMIT_ATTEMPTS; attempt += 1) {
    try {
      await session.commitTransaction();
      return;
    } catch (error) {
      const unknownCommit = errorLabel(
        error,
        "UnknownTransactionCommitResult",
      );
      if (unknownCommit && attempt < MAX_COMMIT_ATTEMPTS) {
        const jitter = 50 + Math.floor(Math.random() * 100) * attempt;
        await sleep(jitter);
        continue;
      }
      throw error;
    }
  }
}
