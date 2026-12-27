import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { env } from "../config/env.ts";
import { AppError } from "../lib/errors.ts";
import { sendSuccess } from "../lib/http.ts";
import { logger } from "../lib/logger.ts";
import { sweepExpiredHolds } from "../modules/booking/expiry.service.ts";

const router = Router();

function isAuthorized(req: { get(name: string): string | undefined }): boolean {
  if (!env.cronSecret) return false;
  const header = req.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return false;
  const presented = Buffer.from(match[1].trim());
  const expected = Buffer.from(env.cronSecret);
  if (presented.length !== expected.length) return false;
  return timingSafeEqual(presented, expected);
}

/**
 * POST /internal/jobs/expire-holds — cleanup sweeper (architecture §10).
 * Correctness never depends on this route: lazy expiry on every read path
 * is authoritative. Protected by CRON_SECRET; Vercel Cron sends it
 * automatically when the env var is set.
 */
router.post("/expire-holds", async (req, res) => {
  if (!env.cronSecret) {
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "The expiry sweeper is not configured (CRON_SECRET is unset).",
    );
  }
  if (!isAuthorized(req)) {
    throw new AppError("UNAUTHENTICATED", "Authentication is required.");
  }

  const rawLimit = req.query.limit;
  let limit = 100;
  if (typeof rawLimit === "string" && rawLimit.trim() !== "") {
    if (!/^\d+$/.test(rawLimit.trim())) {
      throw new AppError("VALIDATION_ERROR", "limit must be an integer.", [
        { path: "limit", code: "invalid_format", message: "Use an integer between 1 and 500." },
      ]);
    }
    limit = Number(rawLimit);
  }

  const result = await sweepExpiredHolds(limit);
  logger.info("Expire-holds sweep completed", {
    requestId: req.requestId,
    scanned: result.scanned,
    expired: result.expired,
  });
  sendSuccess(req, res, {
    scanned: result.scanned,
    expired: result.expired,
    at: new Date().toISOString(),
  });
});

export default router;
