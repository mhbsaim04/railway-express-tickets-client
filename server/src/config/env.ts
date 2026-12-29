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
  // SSLCommerz Hosted Checkout. Store credentials are optional at boot so
  // non-payment routes still run; checkout fails fast when they are missing.
  // Callback URLs fall back to APP_ORIGIN-derived defaults in the client.
  SSLCOMMERZ_STORE_ID: optionalString(z.string().trim().min(1)),
  SSLCOMMERZ_STORE_PASSWORD: optionalString(z.string().min(1)),
  SSLCOMMERZ_IS_SANDBOX: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === undefined || value === "true"),
  SSLCOMMERZ_SUCCESS_URL: optionalString(z.url()),
  SSLCOMMERZ_FAIL_URL: optionalString(z.url()),
  SSLCOMMERZ_CANCEL_URL: optionalString(z.url()),
  SSLCOMMERZ_IPN_URL: optionalString(z.url()),
  // Non-production overrides for the gateway/validation base URLs (tests).
  SSLCOMMERZ_GATEWAY_BASE_URL: optionalString(z.url()),
  SSLCOMMERZ_VALIDATION_BASE_URL: optionalString(z.url()),
  SSLCOMMERZ_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(100)
    .max(30_000)
    .optional()
    .default(15_000),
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
  sslcommerzStoreId: raw.SSLCOMMERZ_STORE_ID,
  sslcommerzStorePassword: raw.SSLCOMMERZ_STORE_PASSWORD,
  sslcommerzIsSandbox: raw.SSLCOMMERZ_IS_SANDBOX,
  sslcommerzSuccessUrl: raw.SSLCOMMERZ_SUCCESS_URL?.replace(/\/+$/, ""),
  sslcommerzFailUrl: raw.SSLCOMMERZ_FAIL_URL?.replace(/\/+$/, ""),
  sslcommerzCancelUrl: raw.SSLCOMMERZ_CANCEL_URL?.replace(/\/+$/, ""),
  sslcommerzIpnUrl: raw.SSLCOMMERZ_IPN_URL?.replace(/\/+$/, ""),
  sslcommerzGatewayBaseUrl: raw.SSLCOMMERZ_GATEWAY_BASE_URL?.replace(/\/+$/, ""),
  sslcommerzValidationBaseUrl: raw.SSLCOMMERZ_VALIDATION_BASE_URL?.replace(/\/+$/, ""),
  sslcommerzTimeoutMs: raw.SSLCOMMERZ_TIMEOUT_MS,
} as const;
