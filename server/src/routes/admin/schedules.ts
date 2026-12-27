import { Router, type Request } from "express";
import type { ObjectId } from "mongodb";
import { requireAdminMutation, requireRole } from "../../auth/verify.ts";
import { AppError } from "../../lib/errors.ts";
import { sendPaginated, sendSuccess } from "../../lib/http.ts";
import {
  notFound,
  parseIfMatch,
  parseInput,
  parseQuery,
  tryParseObjectId,
} from "../../lib/validation.ts";
import { requireJsonBody } from "../../middleware/security.ts";
import type { AuditActor } from "../../modules/catalog/stations.service.ts";
import {
  cancelSchedule,
  createSchedule,
  getAdminSchedule,
  listAdminSchedules,
  publishSchedule,
  repairSchedule,
  updateSchedule,
} from "../../modules/schedules/schedules.service.ts";
import {
  adminSchedulesQuerySchema,
  cancelScheduleSchema,
  createScheduleSchema,
  updateScheduleSchema,
} from "../../modules/schedules/schemas.ts";

const router = Router();

const requireAdminRead = requireRole("admin");

function actorFrom(req: Request): AuditActor {
  const context = req.auth;
  if (!context) {
    throw new AppError("UNAUTHENTICATED", "Authentication is required.");
  }
  return {
    actorId: context.userId,
    actorRole: context.role,
    requestId: req.requestId,
  };
}

function idParam(req: Request, label: string): ObjectId {
  const raw: unknown = req.params.id;
  const id = typeof raw === "string" ? tryParseObjectId(raw) : null;
  if (!id) throw notFound(`${label} not found.`);
  return id;
}

router.get("/", ...requireAdminRead, async (req, res) => {
  const query = parseQuery(adminSchedulesQuerySchema, req.query);
  const result = await listAdminSchedules(query);
  sendPaginated(req, res, result.items, {
    page: result.page,
    limit: result.limit,
    total: result.total,
  });
});

router.post(
  "/",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const input = parseInput(createScheduleSchema, req.body, "body");
    const schedule = await createSchedule(input, actorFrom(req));
    sendSuccess(req, res, schedule, { status: 201 });
  },
);

router.get("/:id", ...requireAdminRead, async (req, res) => {
  const schedule = await getAdminSchedule(idParam(req, "Schedule"));
  sendSuccess(req, res, schedule);
});

router.patch(
  "/:id",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const id = idParam(req, "Schedule");
    const ifMatch = parseIfMatch(req.get("if-match"));
    const input = parseInput(updateScheduleSchema, req.body, "body");
    const schedule = await updateSchedule(id, input, ifMatch, actorFrom(req));
    sendSuccess(req, res, schedule);
  },
);

router.post(
  "/:id/publish",
  ...requireAdminMutation,
  async (req, res) => {
    const result = await publishSchedule(idParam(req, "Schedule"), actorFrom(req));
    sendSuccess(req, res, result);
  },
);

router.post(
  "/:id/repair-inventory",
  ...requireAdminMutation,
  async (req, res) => {
    const result = await repairSchedule(idParam(req, "Schedule"), actorFrom(req));
    sendSuccess(req, res, result);
  },
);

router.post(
  "/:id/cancel",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const id = idParam(req, "Schedule");
    const body =
      req.body && typeof req.body === "object" ? (req.body as { reason?: unknown }) : {};
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length < 3) {
      throw new AppError(
        "REASON_REQUIRED",
        "A cancellation reason of at least 3 characters is required.",
        [
          {
            path: "reason",
            code: "required",
            message: "Tell passengers why this schedule is being cancelled.",
          },
        ],
      );
    }
    parseInput(cancelScheduleSchema, req.body, "body");
    const result = await cancelSchedule(id, reason, actorFrom(req));
    sendSuccess(req, res, result, { status: 202 });
  },
);

export default router;
