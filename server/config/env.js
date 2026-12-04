import { z } from "zod";

// Node >= 20.12 can read a local .env file without a dependency. On Vercel
// there is no .env file and configuration comes from the platform.
try {
  process.loadEnvFile();
} catch (error) {
  if (error?.code !== "ENOENT") {
    throw error;
  }
}

const optionalString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().optional(),
);

const optionalUrl = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().url().optional(),
);

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(4000),

  MONGODB_URI: z.string().min(1),
  MONGODB_DB: z.string().min(1).default("railway_express"),
  MONGODB_MAX_POOL_SIZE: z.coerce.number().int().min(1).max(50).default(10),

  CLIENT_ORIGIN: z.string().url().default("http://localhost:3000"),

  BETTER_AUTH_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(32).optional(),
  ),
  BETTER_AUTH_URL: optionalUrl,

  SSLCOMMERZ_STORE_ID: optionalString,
  SSLCOMMERZ_STORE_PASSWORD: optionalString,
  SSLCOMMERZ_IS_SANDBOX: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  SSLCOMMERZ_SUCCESS_URL: optionalUrl,
  SSLCOMMERZ_FAIL_URL: optionalUrl,
  SSLCOMMERZ_CANCEL_URL: optionalUrl,
  SSLCOMMERZ_IPN_URL: optionalUrl,
  CRON_SECRET: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(16).optional(),
  ),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${issues}`);
}

export const env = Object.freeze(parsed.data);
