"use client";

import { authClient } from "@/lib/auth-client";

// The API JWT lives in memory only: never in localStorage, sessionStorage,
// cookies written by JS, or a URL. A page reload simply mints a new one from
// the first-party Better Auth session cookie.
const REFRESH_MARGIN_MS = 30_000;
const OPAQUE_TOKEN_LIFETIME_MS = 5 * 60_000;

let cachedToken: string | null = null;
let cachedExpiresAt = 0;
let inflight: Promise<string | null> | null = null;
// Bumped on clear so an in-flight mint from before sign-out can never
// repopulate the cache.
let generation = 0;

function readExpiry(token: string): number {
  try {
    const segment = token.split(".")[1];
    if (!segment) return 0;
    const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      "=",
    );
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function isFresh(): boolean {
  return (
    cachedToken !== null && Date.now() + REFRESH_MARGIN_MS < cachedExpiresAt
  );
}

async function mint(): Promise<string | null> {
  const requestGeneration = generation;
  try {
    const { data, error } = await authClient.token();
    if (error || !data?.token) return null;
    const token = data.token;
    const expiresAt = readExpiry(token);
    if (requestGeneration === generation) {
      cachedToken = token;
      cachedExpiresAt =
        expiresAt > 0 ? expiresAt : Date.now() + OPAQUE_TOKEN_LIFETIME_MS;
    }
    return token;
  } catch {
    return null;
  }
}

/** Returns the cached token only when it is still comfortably valid. */
export function peekAccessToken(): string | null {
  return isFresh() ? cachedToken : null;
}

/** Drops the cached token (401, sign-out, or a role-changed response). */
export function clearAccessToken(): void {
  generation += 1;
  cachedToken = null;
  cachedExpiresAt = 0;
  inflight = null;
}

/**
 * Returns a valid API JWT, minting one from the session cookie when needed.
 * Concurrent callers share a single in-flight mint request.
 */
export async function getAccessToken(
  options: { forceRefresh?: boolean } = {},
): Promise<string | null> {
  if (!options.forceRefresh && isFresh()) return cachedToken;
  if (inflight) return inflight;

  const promise = mint().finally(() => {
    if (inflight === promise) inflight = null;
  });
  inflight = promise;
  return promise;
}
