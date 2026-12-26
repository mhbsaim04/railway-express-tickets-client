import app from "./app.ts";
import { connectToMongoDB } from "./config/db.ts";

const port = Number(process.env.PORT ?? 4000);

// Connect before accepting traffic: Better Auth and every domain route need
// Mongo, and the Vercel function waits for this top-level await on cold start.
await connectToMongoDB();

if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`API listening on http://localhost:${port}`);
  });
}

export default app;
