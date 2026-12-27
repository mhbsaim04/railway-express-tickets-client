import { Router, type Request } from "express";
import type { ObjectId } from "mongodb";
import { requireAdminMutation, requireRole } from "../../auth/verify.ts";
import { AppError } from "../../lib/errors.ts";
import { sendNoContent, sendPaginated, sendSuccess } from "../../lib/http.ts";
import { adminListQuerySchema } from "../../lib/query.ts";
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
  createStation,
  deleteStation,
  getAdminStation,
  listAdminStations,
  updateStation,
} from "../../modules/catalog/stations.service.ts";
import {
  createTrain,
  deleteTrain,
  getAdminTrain,
  listAdminTrains,
  updateTrain,
} from "../../modules/catalog/trains.service.ts";
import {
  createCoach,
  deleteCoach,
  getAdminCoach,
  listCoachSeats,
  listTrainCoaches,
  updateCoach,
} from "../../modules/catalog/coaches.service.ts";
import {
  createRoute,
  deleteRoute,
  getAdminRoute,
  listAdminRoutes,
  updateRoute,
} from "../../modules/catalog/routes.service.ts";
import {
  coachesListQuerySchema,
  createCoachSchema,
  createRouteSchema,
  createStationSchema,
  createTrainSchema,
  seatsListQuerySchema,
  updateCoachSchema,
  updateRouteSchema,
  updateStationSchema,
  updateTrainSchema,
} from "../../modules/catalog/schemas.ts";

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

// ---------------------------------------------------------------------------
// Stations
// ---------------------------------------------------------------------------

router.get("/stations", ...requireAdminRead, async (req, res) => {
  const query = parseQuery(adminListQuerySchema, req.query);
  const result = await listAdminStations(query);
  sendPaginated(req, res, result.items, {
    page: result.page,
    limit: result.limit,
    total: result.total,
  });
});

router.post(
  "/stations",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const input = parseInput(createStationSchema, req.body, "body");
    const station = await createStation(input, actorFrom(req));
    sendSuccess(req, res, station, { status: 201 });
  },
);

router.get("/stations/:id", ...requireAdminRead, async (req, res) => {
  const station = await getAdminStation(idParam(req, "Station"));
  sendSuccess(req, res, station);
});

router.patch(
  "/stations/:id",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const id = idParam(req, "Station");
    const ifMatch = parseIfMatch(req.get("if-match"));
    const input = parseInput(updateStationSchema, req.body, "body");
    const station = await updateStation(id, input, ifMatch, actorFrom(req));
    sendSuccess(req, res, station);
  },
);

router.delete("/stations/:id", ...requireAdminMutation, async (req, res) => {
  await deleteStation(idParam(req, "Station"), actorFrom(req));
  sendNoContent(res);
});

// ---------------------------------------------------------------------------
// Trains
// ---------------------------------------------------------------------------

router.get("/trains", ...requireAdminRead, async (req, res) => {
  const query = parseQuery(adminListQuerySchema, req.query);
  const result = await listAdminTrains(query);
  sendPaginated(req, res, result.items, {
    page: result.page,
    limit: result.limit,
    total: result.total,
  });
});

router.post(
  "/trains",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const input = parseInput(createTrainSchema, req.body, "body");
    const train = await createTrain(input, actorFrom(req));
    sendSuccess(req, res, train, { status: 201 });
  },
);

router.get("/trains/:id", ...requireAdminRead, async (req, res) => {
  const train = await getAdminTrain(idParam(req, "Train"));
  sendSuccess(req, res, train);
});

router.patch(
  "/trains/:id",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const id = idParam(req, "Train");
    const ifMatch = parseIfMatch(req.get("if-match"));
    const input = parseInput(updateTrainSchema, req.body, "body");
    const train = await updateTrain(id, input, ifMatch, actorFrom(req));
    sendSuccess(req, res, train);
  },
);

router.delete("/trains/:id", ...requireAdminMutation, async (req, res) => {
  await deleteTrain(idParam(req, "Train"), actorFrom(req));
  sendNoContent(res);
});

// ---------------------------------------------------------------------------
// Coaches and seats
// ---------------------------------------------------------------------------

router.get(
  "/trains/:id/coaches",
  ...requireAdminRead,
  async (req, res) => {
    const trainId = idParam(req, "Train");
    const query = parseQuery(coachesListQuerySchema, req.query);
    const result = await listTrainCoaches(trainId, query);
    sendPaginated(req, res, result.items, {
      page: result.page,
      limit: result.limit,
      total: result.total,
    });
  },
);

router.post(
  "/trains/:id/coaches",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const trainId = idParam(req, "Train");
    const input = parseInput(createCoachSchema, req.body, "body");
    const result = await createCoach(trainId, input, actorFrom(req));
    sendSuccess(req, res, result, { status: 201 });
  },
);

router.get("/coaches/:id", ...requireAdminRead, async (req, res) => {
  const coach = await getAdminCoach(idParam(req, "Coach"));
  sendSuccess(req, res, coach);
});

router.patch(
  "/coaches/:id",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const id = idParam(req, "Coach");
    const ifMatch = parseIfMatch(req.get("if-match"));
    const input = parseInput(updateCoachSchema, req.body, "body");
    const coach = await updateCoach(id, input, ifMatch, actorFrom(req));
    sendSuccess(req, res, coach);
  },
);

router.delete("/coaches/:id", ...requireAdminMutation, async (req, res) => {
  await deleteCoach(idParam(req, "Coach"), actorFrom(req));
  sendNoContent(res);
});

router.get("/coaches/:id/seats", ...requireAdminRead, async (req, res) => {
  const coachId = idParam(req, "Coach");
  const query = parseQuery(seatsListQuerySchema, req.query);
  const result = await listCoachSeats(coachId, query);
  sendPaginated(req, res, result.items, {
    page: result.page,
    limit: result.limit,
    total: result.total,
  });
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

router.get("/routes", ...requireAdminRead, async (req, res) => {
  const query = parseQuery(adminListQuerySchema, req.query);
  const result = await listAdminRoutes(query);
  sendPaginated(req, res, result.items, {
    page: result.page,
    limit: result.limit,
    total: result.total,
  });
});

router.post(
  "/routes",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const input = parseInput(createRouteSchema, req.body, "body");
    const route = await createRoute(input, actorFrom(req));
    sendSuccess(req, res, route, { status: 201 });
  },
);

router.get("/routes/:id", ...requireAdminRead, async (req, res) => {
  const route = await getAdminRoute(idParam(req, "Route"));
  sendSuccess(req, res, route);
});

router.patch(
  "/routes/:id",
  ...requireAdminMutation,
  requireJsonBody,
  async (req, res) => {
    const id = idParam(req, "Route");
    const ifMatch = parseIfMatch(req.get("if-match"));
    const input = parseInput(updateRouteSchema, req.body, "body");
    const route = await updateRoute(id, input, ifMatch, actorFrom(req));
    sendSuccess(req, res, route);
  },
);

router.delete("/routes/:id", ...requireAdminMutation, async (req, res) => {
  await deleteRoute(idParam(req, "Route"), actorFrom(req));
  sendNoContent(res);
});

export default router;
