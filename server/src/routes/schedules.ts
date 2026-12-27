import { Router, type Request, type Response } from "express";
import { sendPaginated, sendSuccess } from "../lib/http.ts";
import { parseQuery } from "../lib/validation.ts";
import {
  getScheduleDetail,
  getScheduleSeats,
  searchSchedules,
} from "../modules/schedules/search.service.ts";
import {
  scheduleSearchQuerySchema,
  scheduleSeatsQuerySchema,
} from "../modules/schedules/schemas.ts";

const router = Router();

function applySearchCache(req: Request, res: Response): void {
  // Availability changes as holds are placed; anonymous responses may be
  // briefly cached, authenticated ones must not be stored.
  if (req.headers.authorization) {
    res.setHeader("Cache-Control", "private, no-store");
  } else {
    res.setHeader("Cache-Control", "public, max-age=30");
  }
}

function applySeatsCache(req: Request, res: Response): void {
  if (req.headers.authorization) {
    res.setHeader("Cache-Control", "private, no-store");
  } else {
    res.setHeader("Cache-Control", "public, max-age=5");
  }
}

/** GET /api/v1/schedules — public train search by station pair and date. */
router.get("/", async (req, res) => {
  const query = parseQuery(scheduleSearchQuerySchema, req.query);
  const result = await searchSchedules(query);
  applySearchCache(req, res);
  sendPaginated(req, res, result.items, {
    page: result.page,
    limit: result.limit,
    total: result.total,
  });
});

/** GET /api/v1/schedules/:id/seats — segment-aware seat availability. */
router.get("/:id/seats", async (req, res) => {
  const rawId = typeof req.params.id === "string" ? req.params.id : "";
  const query = parseQuery(scheduleSeatsQuerySchema, req.query);
  const availability = await getScheduleSeats(rawId, query);
  applySeatsCache(req, res);
  sendSuccess(req, res, availability);
});

/** GET /api/v1/schedules/:id — public journey detail. */
router.get("/:id", async (req, res) => {
  const rawId = typeof req.params.id === "string" ? req.params.id : "";
  const detail = await getScheduleDetail(rawId);
  applySearchCache(req, res);
  sendSuccess(req, res, detail);
});

export default router;
