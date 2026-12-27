import app from "./app.ts";
import { connectToMongoDB } from "./config/db.ts";
import { env } from "./config/env.ts";
import { ensureIndexes } from "./db/indexes.ts";
import { logger } from "./lib/logger.ts";

// Connect before accepting traffic: Better Auth and every domain route need
// Mongo, and the Vercel function waits for this top-level await on cold start.
await connectToMongoDB();

try {
  await ensureIndexes();
} catch (error) {
  logger.error("Index setup failed; refusing to start", {
    error: error instanceof Error ? error.message : String(error),
  });
  throw error;
}

if (!process.env.VERCEL) {
  app.listen(env.port, () => {
    console.log(`API listening on http://localhost:${env.port}`);
  });
}

export default app;
