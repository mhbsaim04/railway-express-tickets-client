import type { Request, RequestHandler } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { fromNodeHeaders } from "better-auth/node";
import { ObjectId } from "mongodb";
import { auth } from "./auth.ts";
import { isUserRole, normalizeRole, type UserRole } from "./roles.ts";
import { env } from "../config/env.ts";
import { db } from "../config/db.ts";
import { AppError } from "../lib/errors.ts";
import { logger } from "../lib/logger.ts";
import { OBJECT_ID_PATTERN } from "../lib/validation.ts";

export interface AuthContext {
  userId: string;
  email: string;
  name: string | null;
  /** Coarse role from the JWT claim or fallback session. */
  role: UserRole;
  /** How the caller authenticated. Mutations require "jwt". */
  via: "jwt" | "session";
}

interface UserRoleDoc {
  _id: ObjectId;
  name?: string;
  email?: string;
  role?: string;
}

const usersCollection = db.collection<UserRoleDoc>("users");

// Remote JWKS fetched from the API's own /api/auth/jwks endpoint, cached by
// jose, and refreshed automatically when an unknown `kid` appears.
const jwks = createRemoteJWKSet(
  new URL("/api/auth/jwks", env.jwksOrigin),
  {
    timeoutDuration: 2000,
    cooldownDuration: 10_000,
    cacheMaxAge: 10 * 60 * 1000,
  },
);

/**
 * Verifies a Better Auth EdDSA JWT: signature, issuer, audience, expiry, and
 * claim shape. Only asymmetric EdDSA is accepted (no `none`, no HMAC).
 * Returns null for any invalid token.
 */
export async function verifyBearerToken(
  token: string,
): Promise<AuthContext | null> {
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: env.betterAuthUrl,
      audience: env.betterAuthUrl,
      algorithms: ["EdDSA"],
      clockTolerance: 5,
    });

    if (typeof payload.sub !== "string" || !OBJECT_ID_PATTERN.test(payload.sub)) {
      return null;
    }
    if (typeof payload.email !== "string" || payload.email.length === 0) {
      return null;
    }
    if (!isUserRole(payload.role)) return null;

    return {
      userId: payload.sub,
      email: payload.email,
      name: typeof payload.name === "string" ? payload.name : null,
      role: payload.role,
      via: "jwt",
    };
  } catch (error) {
    // Do not log the token or its contents. A short error code is enough for
    // diagnosing JWKS outages versus bad signatures.
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "ERR_JWT_INVALID";
    if (code.startsWith("ERR_JWKS") || code === "ERR_JOSE_GENERIC") {
      logger.warn("JWKS verification unavailable", { code });
    }
    return null;
  }
}

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

/**
 * Approved authentication order:
 * 1. Bearer JWT verified with jose against the cached JWKS.
 * 2. Better Auth session-cookie fallback via auth.api.getSession().
 * 3. null (caller responds 401 UNAUTHENTICATED).
 */
export async function authenticateRequest(
  req: Request,
): Promise<AuthContext | null> {
  const token = bearerToken(req);
  if (token) {
    const verified = await verifyBearerToken(token);
    if (verified) return verified;
  }

  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;

  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
    if (!session?.user) return null;

    const user = session.user as {
      id?: unknown;
      email?: unknown;
      name?: unknown;
      role?: unknown;
    };
    if (typeof user.id !== "string" || user.id.length === 0) return null;
    if (typeof user.email !== "string" || user.email.length === 0) return null;

    return {
      userId: user.id,
      email: user.email,
      name: typeof user.name === "string" ? user.name : null,
      role: normalizeRole(user.role),
      via: "session",
    };
  } catch (error) {
    logger.warn("Session fallback failed", {
      requestId: req.requestId,
      error: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
}

/** Populates req.auth when credentials are present; never rejects by itself. */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const context = await authenticateRequest(req);
  if (context) req.auth = context;
  next();
};

export const requireAuth: RequestHandler[] = [
  authenticate,
  (req, _res, next) => {
    if (!req.auth) {
      next(new AppError("UNAUTHENTICATED", "Authentication is required."));
      return;
    }
    next();
  },
];

/** Mutations require a Bearer JWT; the session cookie alone cannot mutate. */
export const requireBearerAuth: RequestHandler[] = [
  authenticate,
  (req, _res, next) => {
    if (!req.auth) {
      next(new AppError("UNAUTHENTICATED", "Authentication is required."));
      return;
    }
    if (req.auth.via !== "jwt") {
      next(
        new AppError(
          "UNAUTHENTICATED",
          "A Bearer token is required for this request.",
        ),
      );
      return;
    }
    next();
  },
];

/** Coarse role gating on the verified JWT claim / fallback session role. */
export function requireRole(...roles: UserRole[]): RequestHandler[] {
  return [
    ...requireAuth,
    (req, _res, next) => {
      const context = req.auth;
      if (!context) {
        next(new AppError("UNAUTHENTICATED", "Authentication is required."));
        return;
      }
      if (!roles.includes(context.role)) {
        next(
          new AppError(
            "FORBIDDEN",
            "Your role does not permit this action.",
          ),
        );
        return;
      }
      next();
    },
  ];
}

/**
 * Admin mutations:
 * - Bearer JWT required (cookie alone cannot mutate).
 * - JWT role claim must be `admin` (coarse gating).
 * - `users.role` is re-read from Mongo before any write; a demoted admin
 *   receives 403 ROLE_CHANGED and no mutation or audit row is written.
 */
export const requireAdminMutation: RequestHandler[] = [
  authenticate,
  async (req, _res, next) => {
    const context = req.auth;
    if (!context) {
      next(new AppError("UNAUTHENTICATED", "Authentication is required."));
      return;
    }
    if (context.via !== "jwt") {
      next(
        new AppError(
          "UNAUTHENTICATED",
          "A Bearer token is required for this request.",
        ),
      );
      return;
    }
    if (context.role !== "admin") {
      next(
        new AppError("FORBIDDEN", "Your role does not permit this action."),
      );
      return;
    }

    if (!OBJECT_ID_PATTERN.test(context.userId)) {
      next(new AppError("UNAUTHENTICATED", "Authentication is required."));
      return;
    }

    const user = await usersCollection.findOne(
      { _id: new ObjectId(context.userId) },
      { projection: { _id: 1, name: 1, email: 1, role: 1 } },
    );

    if (!user) {
      next(new AppError("UNAUTHENTICATED", "Authentication is required."));
      return;
    }

    if (normalizeRole(user.role) !== "admin") {
      next(
        new AppError(
          "ROLE_CHANGED",
          "Your admin role is no longer active. Sign in again.",
        ),
      );
      return;
    }

    req.auth = {
      ...context,
      role: "admin",
      email: user.email ?? context.email,
      name: user.name ?? context.name,
    };
    next();
  },
];
