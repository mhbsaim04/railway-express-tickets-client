import { createHash } from "node:crypto";

/**
 * Idempotency helpers (api-specification §7): a request body is canonicalized
 * (object keys sorted recursively, array order preserved) and hashed, so key
 * order and whitespace cannot change the payload hash. Keys are scoped per
 * user and route by the caller (unique index on `(userId, idempotencyKey)`).
 */

export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,64}$/;

export function isValidIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" && IDEMPOTENCY_KEY_PATTERN.test(value);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalPayload(body: unknown): string {
  return JSON.stringify(canonicalize(body));
}

export function hashPayload(body: unknown): string {
  return createHash("sha256").update(canonicalPayload(body), "utf8").digest("hex");
}
