import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import helmet from "helmet";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./auth/auth.ts";
import { env } from "./config/env.ts";
import { errorHandler, notFoundHandler } from "./middleware/error.ts";
import { requestIdMiddleware } from "./middleware/request-id.ts";
import router from "./routes/index.ts";
import jobsRouter from "./routes/jobs.ts";
import paymentsRouter from "./routes/payments.ts";
import { healthHandler } from "./routes/health.ts";

const app: Express = express();

app.disable("x-powered-by");

const trustedOrigins = Array.from(
  new Set([env.appOrigin, env.betterAuthUrl]),
);

// Request id first so every response (including errors) carries it.
app.use(requestIdMiddleware);

// API-only security headers; the Next.js app owns its own CSP.
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "same-site" },
    xFrameOptions: { action: "deny" },
  }),
);

// Strict CORS allowlist: only the app origin and Better Auth origin.
app.use(cors({ origin: trustedOrigins, credentials: true }));

// Better Auth must be mounted before express.json() so it can parse its own
// request bodies. Express 5 requires a named wildcard.
app.all("/api/auth/*splat", toNodeHandler(auth));

app.use(express.json({ limit: "1mb" }));

app.get("/health", healthHandler);
app.use("/internal/jobs", jobsRouter);
// SSLCommerz alias: same handlers as /api/v1/payments/* (configured in the
// gateway dashboard and IPN URL). The IPN route parses form bodies itself.
app.use("/api/payments", paymentsRouter);
app.use("/api/v1", router);

app.get("/", (_req: Request, res: Response) => {
  res.json({ name: "Railway Express Tickets API", health: "/health" });
});

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
