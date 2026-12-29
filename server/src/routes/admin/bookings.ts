import { Router } from "express";
import { z } from "zod";
import { requireRole } from "../../auth/verify.ts";
import { sendPaginated, sendSuccess } from "../../lib/http.ts";
import { intQuery, pageQuery } from "../../lib/query.ts";
import { parseQuery } from "../../lib/validation.ts";
import { dateStringSchema } from "../../modules/schedules/schemas.ts";
import {
  BOOKING_STATUSES,
  PAYMENT_SUMMARY_STATUSES,
} from "../../modules/booking/types.ts";
import {
  getAdminBookingDetail,
  listAdminBookings,
} from "../../modules/booking/bookings.service.ts";
import { sweepExpiredHolds } from "../../modules/booking/expiry.service.ts";
import { logger } from "../../lib/logger.ts";

const router = Router();

const adminBookingsQuerySchema = z
  .object({
    pnr: z
      .string()
      .regex(/^[0-9A-HJKMNP-TV-Z]{8}$/, "PNR must be 8 uppercase Crockford characters.")
      .optional(),
    status: z.enum(BOOKING_STATUSES).optional(),
    paymentStatus: z.enum(PAYMENT_SUMMARY_STATUSES).optional(),
    scheduleId: z.string().regex(/^[0-9a-f]{24}$/).optional(),
    userId: z.string().regex(/^[0-9a-f]{24}$/).optional(),
    from: dateStringSchema.optional(),
    to: dateStringSchema.optional(),
    page: pageQuery,
    limit: intQuery({ min: 1, max: 100, defaultValue: 20 }),
  })
  .strict()
  .refine(
    (query) => !query.from || !query.to || query.from <= query.to,
    { path: ["to"], message: "to must be on or after from." },
  )
  .refine(
    (query) => {
      if (!query.from || !query.to) return true;
      const days =
        (Date.parse(query.to) - Date.parse(query.from)) / 86_400_000;
      return days <= 366;
    },
    { path: ["to"], message: "Date range must not exceed 366 days." },
  );

type AdminBookingsQuery = z.infer<typeof adminBookingsQuerySchema>;

/** GET /api/v1/admin/bookings — all bookings with filters (ADM-005). */
router.get("/", ...requireRole("admin"), async (req, res) => {
  const query: AdminBookingsQuery = parseQuery(adminBookingsQuerySchema, req.query);
  // Persist lazy expiry in bulk so statuses are authoritative in the list.
  try {
    await sweepExpiredHolds(200);
  } catch (error) {
    logger.warn("Admin bookings sweep failed; serving persisted state", {
      requestId: req.requestId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  const result = await listAdminBookings(query);
  sendPaginated(req, res, result.items, {
    page: result.page,
    limit: result.limit,
    total: result.total,
  });
});

/** GET /api/v1/admin/bookings/:id — full detail plus booking events. */
router.get("/:id", ...requireRole("admin"), async (req, res) => {
  const rawId = typeof req.params.id === "string" ? req.params.id : "";
  const detail = await getAdminBookingDetail(rawId);
  sendSuccess(req, res, detail);
});

export default router;
