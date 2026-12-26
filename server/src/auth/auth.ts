import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { jwt } from "better-auth/plugins";
import { client, db } from "../config/db.ts";

const isProduction = process.env.NODE_ENV === "production";

const trimSlash = (value: string) => value.replace(/\/+$/, "");

// The public app origin. The browser talks to Next.js, which rewrites
// /api/auth/* to this API, so cookies stay first-party on the app origin.
const appOrigin = trimSlash(
  process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
);

const trustedOrigins = Array.from(
  new Set(
    [appOrigin, process.env.APP_ORIGIN?.trim()]
      .filter((origin): origin is string => Boolean(origin))
      .map(trimSlash),
  ),
);

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) {
  throw new Error(
    "BETTER_AUTH_SECRET is not set. Add it to server/.env (see server/.env.example).",
  );
}

export const auth = betterAuth({
  appName: "Railway Express Tickets",
  secret,
  baseURL: appOrigin,
  basePath: "/api/auth",
  trustedOrigins,

  // Passing the MongoClient lets adapter writes run inside transactions.
  database: mongodbAdapter(db, { client }),

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    // Email delivery is not wired yet, so sign-up signs the user in directly.
    requireEmailVerification: false,
  },

  // Collection names follow docs/database-design.md §4.
  user: {
    modelName: "users",
    additionalFields: {
      // Server-owned: never accepted from sign-up or profile input.
      role: {
        type: "string",
        required: false,
        defaultValue: "passenger",
        input: false,
        returned: true,
      },
    },
  },
  session: {
    modelName: "sessions",
    // 7 days, rolling refresh once per day.
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  account: { modelName: "accounts" },
  verification: { modelName: "verifications" },

  // docs/api-specification.md §6 (best-effort; Better Auth enables limits in
  // production by default and stores counters in memory).
  rateLimit: {
    customRules: {
      "/sign-in/email": { window: 15 * 60, max: 10 },
      "/sign-up/email": { window: 60 * 60, max: 5 },
    },
  },

  advanced: {
    database: {
      // Let the Mongo adapter generate ObjectId values for _id.
      generateId: false,
    },
    useSecureCookies: isProduction,
    defaultCookieAttributes: {
      httpOnly: true,
      secure: isProduction,
      // SSLCommerz returns may be cross-site POSTs in production.
      sameSite: isProduction ? "none" : "lax",
      path: "/",
    },
  },

  databaseHooks: {
    user: {
      create: {
        // Defence in depth: even if a caller sneaks a role into the payload,
        // every self-registered account starts as a passenger.
        before: async (user) => ({
          data: { ...user, role: "passenger" },
        }),
      },
    },
  },

  plugins: [
    jwt({
      jwt: {
        issuer: appOrigin,
        audience: appOrigin,
        expirationTime: "15m",
        definePayload: ({ user }) => ({
          sub: user.id,
          email: user.email,
          name: user.name,
          role: (user as { role?: string }).role ?? "passenger",
        }),
      },
      jwks: {
        keyPairConfig: { alg: "EdDSA", crv: "Ed25519" },
      },
    }),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
