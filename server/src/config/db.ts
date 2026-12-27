import { MongoClient } from "mongodb";
import { env } from "./env.ts";

export const client = new MongoClient(env.mongodbUri, {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 5000,
  retryWrites: true,
  appName: "railway-express-tickets",
});

export const db = client.db(env.mongodbDb);

export async function connectToMongoDB() {
  await client.connect();
  console.log("You successfully connected to MongoDB!");
  return client;
}

export async function disconnectFromMongoDB() {
  await client.close();
}

/** Lightweight liveness probe used by GET /health. */
export async function pingMongo(): Promise<boolean> {
  try {
    await db.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}
