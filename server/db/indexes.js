import { logger } from "../lib/logger.js";

// Index definitions are added by the DB tasks. Keeping the runner here means
// deployment can apply every index idempotently without changing the entry.
export const INDEX_SPECS = [];

export async function createIndexes(db) {
  for (const { collection, indexes } of INDEX_SPECS) {
    if (!indexes || indexes.length === 0) {
      continue;
    }

    await db.collection(collection).createIndexes(indexes);
    logger.info("mongo.indexes.created", {
      collection,
      count: indexes.length,
    });
  }
}
