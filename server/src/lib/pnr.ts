import { randomBytes } from "node:crypto";

/**
 * PNR generation (database design §6.3): 8 characters from the Crockford
 * base32 alphabet (excludes I, L, O, U). The alphabet size (32) divides 256,
 * so `byte % 32` is unbiased and needs no rejection sampling.
 */
export const PNR_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const PNR_PATTERN = /^[0-9A-HJKMNP-TV-Z]{8}$/;
export const PNR_LENGTH = 8;

export function generatePnr(): string {
  const bytes = randomBytes(PNR_LENGTH);
  let pnr = "";
  for (let i = 0; i < PNR_LENGTH; i += 1) {
    pnr += PNR_ALPHABET[bytes[i] % 32];
  }
  return pnr;
}

/** True when a Mongo duplicate-key error is specifically a PNR collision. */
export function isPnrDuplicateKey(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as {
    code?: unknown;
    keyPattern?: Record<string, unknown>;
    keyValue?: Record<string, unknown>;
  };
  if (candidate.code !== 11000) return false;
  if (candidate.keyPattern && "pnr" in candidate.keyPattern) return true;
  if (candidate.keyValue && "pnr" in candidate.keyValue) return true;
  return false;
}

/** True when a duplicate-key error is the per-user idempotency scope. */
export function isIdempotencyDuplicateKey(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as {
    code?: unknown;
    keyPattern?: Record<string, unknown>;
  };
  if (candidate.code !== 11000) return false;
  return Boolean(candidate.keyPattern && "idempotencyKey" in candidate.keyPattern);
}

/** True when a duplicate-key error is the one-live-hold-per-user index. */
export function isActiveHoldDuplicateKey(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as {
    code?: unknown;
    keyPattern?: Record<string, unknown>;
  };
  if (candidate.code !== 11000) return false;
  return Boolean(
    candidate.keyPattern &&
      "userId" in candidate.keyPattern &&
      Object.keys(candidate.keyPattern).length === 1,
  );
}
