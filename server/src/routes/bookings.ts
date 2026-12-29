import { Router, type Request } from "express";
import { requireAuth, requireBearerAuth, type AuthContext } from "../auth/verify.ts";
import { AppError } from "../lib/errors.ts";
import { sendPaginated, sendSuccess } from "../lib/http.ts";
import { hashPayload, isValidIdempotencyKey } from "../lib/idempotency.ts";
import { parseInput, parseQuery } from "../lib/validation.ts";
import { requireJsonBody } from "../middleware/security.ts";
import {
  cancelBooking,
  createBooking,
  getBookingDetail,
  listBookings,
  releaseHold,
} from "../modules/booking/bookings.service.ts";
import {
  cancelBookingSchema,
  createBookingSchema,
  listBookingsQuerySchema,
} from "../modules/booking/schemas.ts";
import { reconcileBookingPayment } from "../modules/payments/payments.service.ts";

const router = Router();

function contextFrom(req: Request): AuthContext {
  const context = req.auth;
  if (!context) {
    throw new AppError("UNAUTHENTICATED", "Authentication is required.");
  }
  return context;
}

function rawId(req: Request): string {
  return typeof req.params.id === "string" ? req.params.id : "";
}

/** GET /api/v1/bookings — caller's own bookings, newest first. */
router.get("/", ...requireAuth, async (req, res) => {
  const query = parseQuery(listBookingsQuerySchema, req.query);
  const result = await listBookings(contextFrom(req), query);
  sendPaginated(req, res, result.items, {
    page: result.page,
    limit: result.limit,
    total: result.total,
  });
});

/** POST /api/v1/bookings — create a held booking (atomic seat acquisition). */
router.post(
  "/",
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
    const input = parseInput(createBookingSchema, req.body, "body");
    const result = await createBooking(
      contextFrom(req),
      input,
      idempotencyKey,
      hashPayload(req.body),
    );
    sendSuccess(req, res, result.booking, {
      status: result.replay ? 200 : 201,
      meta: { idempotentReplay: result.replay },
    });
  },
);

/** GET /api/v1/bookings/:id — owner or admin detail with server actions. */
router.get("/:id", ...requireAuth, async (req, res) => {
  const detail = await getBookingDetail(contextFrom(req), rawId(req));
  sendSuccess(req, res, detail);
});

/** DELETE /api/v1/bookings/:id/hold — release a live hold. */
router.delete("/:id/hold", ...requireBearerAuth, async (req, res) => {
  const result = await releaseHold(contextFrom(req), rawId(req), req.requestId);
  sendSuccess(req, res, result);
});

/** POST /api/v1/bookings/:id/reconcile-payment — query gateway + finalize idempotently. */
router.post("/:id/reconcile-payment", ...requireBearerAuth, async (req, res) => {
  const result = await reconcileBookingPayment(contextFrom(req), rawId(req));
  sendSuccess(req, res, result);
});

/** POST /api/v1/bookings/:id/cancel — cancel held or confirmed booking. */
router.post(
  "/:id/cancel",
  ...requireBearerAuth,
  requireJsonBody,
  async (req, res) => {
    const input = parseInput(cancelBookingSchema, req.body ?? {}, "body");
    const result = await cancelBooking(contextFrom(req), rawId(req), input, req.requestId);
    sendSuccess(req, res, result);
  },
);

export default router;
