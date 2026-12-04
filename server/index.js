import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { closeDatabase, connectToDatabase } from "./db/mongo.js";
import { logger } from "./lib/logger.js";

// Top-level await: the module finishes evaluating only after MongoDB answers,
// so the first request never races the connection on a cold start.
await connectToDatabase();

const app = createApp();

export default app;

if (!process.env.VERCEL) {
  const server = app.listen(env.PORT, () => {
    logger.info("api.listening", { port: env.PORT });
  });

  const shutdown = (signal) => {
    logger.info("api.shutdown", { signal });
    server.close(async () => {
      await closeDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
