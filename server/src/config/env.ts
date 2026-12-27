import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { z } from "zod";

// Load server/.env by path relative to this file (works from src/ in dev
// and dist/ in build, regardless of the process working directory).
// Existing process env vars (Vercel, CI) take precedence.
const serverRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
config({ path: path.resolve(serverRoot, ".env") });

const optionalString = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    schema.optional(),
  );

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().trim().min(1, "MONGODB_URI is required"),
  MONGODB_DB: z.string().trim().min(1).default("railwayDB"),
  APP_ORIGIN: z.url().transform((value) => value.replace(/\/+$/, "")),
  BETTER_AUTH_URL: z.url().transform((value) => value.replace(/\/+$/, "")),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  JWKS_ORIGIN: optionalString(z.url()),
  VERCEL_URL: optionalString(z.string().trim().min(1)),
  // Shared secret for POST /internal/jobs/expire-holds (Vercel Cron sends it
  // as a Bearer token when set). Required in production, optional locally.
  CRON_SECRET: optionalString(z.string().min(16)),
});

if (process.env.NODE_ENV === "production" && !process.env.CRON_SECRET?.trim()) {
  throw new Error(
    "Invalid server environment configuration — CRON_SECRET is required in production. Check server/.env (see server/.env.example).",
  );
}

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
  throw new Error(
    `Invalid server environment configuration — ${issues}. Check server/.env (see server/.env.example).`,
  );
}

const raw = parsed.data;

// JWKS_ORIGIN is the origin the API uses to fetch Better Auth's public JWKS.
// Locally the API listens on its own port, while BETTER_AUTH_URL stays the
// public app origin (issuer/audience). On Vercel the deployment URL serves the
// same function, and an explicit JWKS_ORIGIN always wins.
const vercelUrl = raw.VERCEL_URL
  ? /^https?:\/\//.test(raw.VERCEL_URL)
    ? raw.VERCEL_URL
    : `https://${raw.VERCEL_URL}`
  : undefined;

const jwksOrigin = (
  raw.JWKS_ORIGIN ?? vercelUrl ?? `http://localhost:${raw.PORT}`
).replace(/\/+$/, "");

export const env = {
  nodeEnv: raw.NODE_ENV,
  isProduction: raw.NODE_ENV === "production",
  port: raw.PORT,
  mongodbUri: raw.MONGODB_URI,
  mongodbDb: raw.MONGODB_DB,
  appOrigin: raw.APP_ORIGIN,
  betterAuthUrl: raw.BETTER_AUTH_URL,
  betterAuthSecret: raw.BETTER_AUTH_SECRET,
  jwksOrigin,
  cronSecret: raw.CRON_SECRET,
} as const;
