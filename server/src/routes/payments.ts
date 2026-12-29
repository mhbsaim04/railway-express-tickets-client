import { Router, type Request } from "express";
import express from "express";
import { createHash } from "node:crypto";
import { requireAuth, requireBearerAuth, type AuthContext } from "../auth/verify.ts";
import { AppError } from "../lib/errors.ts";
import { sendSuccess } from "../lib/http.ts";
import { hashPayload, isValidIdempotencyKey } from "../lib/idempotency.ts";
import { parseInput } from "../lib/validation.ts";
import { requireJsonBody } from "../middleware/security.ts";
import { createCheckoutSchema } from "../modules/payments/schemas.ts";
import {
  createCheckout,
  getPaymentStatus,
  processIpn,
} from "../modules/payments/payments.service.ts";
import { logger } from "../lib/logger.ts";

const router = Router();

function contextFrom(req: Request): AuthContext {
  const context = req.auth;
  if (!context) {
    throw new AppError("UNAUTHENTICATED", "Authentication is required.");
  }
  return context;
}

/** POST /checkout — create/replay an SSLCommerz Hosted Checkout session. */
router.post(
  "/checkout",
  ...requireBearerAuth,
  requireJsonBody,
  async (req, res) => {
    const idempotencyKey = req.get("idempotency-key");
    if (!isValidIdempotencyKey(idempotencyKey)) {
      throw new AppError(
        "IDEMPOTENCY_KEY_INVALID",
        "A valid Idempotency-Key header (8-64 chars) is required.",
        [
          {
            path: "Idempotency-Key",
            code: "invalid_format",
            message: "Send an Idempotency-Key header, for example a UUID.",
          },
        ],
      );
    }
    const input = parseInput(createCheckoutSchema, req.body, "body");
    const result = await createCheckout(
      contextFrom(req),
      input.bookingId,
      idempotencyKey,
      hashPayload(req.body),
    );
    sendSuccess(req, res, result.checkout, {
      status: 200,
      meta: { idempotentReplay: result.replay },
    });
  },
);

/** GET /:id/status — payment + booking state for polling (never calls gateway). */
router.get("/:id/status", ...requireAuth, async (req, res) => {
  const rawId = typeof req.params.id === "string" ? req.params.id : "";
  const status = await getPaymentStatus(contextFrom(req), rawId);
  sendSuccess(req, res, status);
});

/**
 * POST /ipn — public SSLCommerz server-to-server notification.
 * Form-encoded only; the JSON parser must not claim these bodies.
 */
router.post(
  "/ipn",
  express.urlencoded({ extended: false, limit: "64kb" }),
  async (req, res) => {
    if (!req.is("application/x-www-form-urlencoded")) {
      throw new AppError(
        "UNSUPPORTED_MEDIA_TYPE",
        "Content-Type must be application/x-www-form-urlencoded.",
      );
    }
    const form = (req.body ?? {}) as Record<string, unknown>;
    // Diagnostic hash only; the raw body (incl. any card_no) is never stored.
    const rawForHash = Object.keys(form)
      .sort()
      .map((key) => `${key}=${String(form[key] ?? "")}`)
      .join("&");
    void createHash("sha256").update(rawForHash).digest("hex");

    // card_no is discarded immediately and must never be logged.
    const { card_no: _discarded, ...safeForm } = form as Record<string, string>;
    void _discarded;

    try {
      await processIpn(safeForm);
    } catch (error) {
      if (error instanceof AppError && error.code === "VALIDATION_UNAVAILABLE") {
        throw error;
      }
      logger.info("IPN processing completed with client error", {
        requestId: req.requestId,
        code: error instanceof AppError ? error.code : "INTERNAL_ERROR",
      });
      throw error;
    }
    res.status(200).json({ status: "ok" });
  },
);

export default router;
