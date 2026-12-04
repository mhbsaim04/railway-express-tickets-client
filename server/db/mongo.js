import { MongoClient } from "mongodb";

import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";

const client = new MongoClient(env.MONGODB_URI, {
  maxPoolSize: env.MONGODB_MAX_POOL_SIZE,
  serverSelectionTimeoutMS: 5000,
  retryWrites: true,
  appName: "railway-express-tickets",
});

let db = null;
let connecting = null;

export async function connectToDatabase() {
  if (db) {
    return db;
  }

  if (!connecting) {
    connecting = client
      .connect()
      .then(() => {
        db = client.db(env.MONGODB_DB);
        logger.info("mongo.connected", { database: env.MONGODB_DB });
        return db;
      })
      .catch((error) => {
        connecting = null;
        throw error;
      });
  }

  return connecting;
}

export function getDb() {
  if (!db) {
    throw new Error("MongoDB is not connected. Call connectToDatabase() first.");
  }

  return db;
}

export function getClient() {
  return client;
}

export function collection(name) {
  return getDb().collection(name);
}

export async function pingDatabase() {
  if (!db) {
    return { ok: false, latencyMs: null };
  }

  const startedAt = performance.now();

  try {
    await db.command({ ping: 1 });
    return {
      ok: true,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  } catch (error) {
    logger.warn("mongo.ping.failed", { message: error?.message });
    return { ok: false, latencyMs: null };
  }
}

export async function withTransaction(fn) {
  const session = client.startSession();

  try {
    let result;

    await session.withTransaction(
      async () => {
        result = await fn(session);
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      },
    );

    return result;
  } finally {
    await session.endSession();
  }
}

export async function closeDatabase() {
  await client.close();
  db = null;
  connecting = null;
}
