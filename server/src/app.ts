import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./auth/auth.ts";
import router from "./routes/index.ts";

const app: Express = express();

const trustedOrigins = Array.from(
  new Set(
    [process.env.APP_ORIGIN, process.env.BETTER_AUTH_URL]
      .filter((origin): origin is string => Boolean(origin))
      .map((origin) => origin.trim().replace(/\/+$/, "")),
  ),
);

app.use(cors({ origin: trustedOrigins, credentials: true }));

// Better Auth must be mounted before express.json() so it can parse its own
// request bodies. Express 5 requires a named wildcard.
app.all("/api/auth/*splat", toNodeHandler(auth));

app.use(express.json({ limit: "1mb" }));

app.use("/api/v1", router);

app.get("/", (_req: Request, res: Response) => {
  res.send("Hello Railway Buddy!!");
});

export default app;
