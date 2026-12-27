import { Decimal128, ObjectId, type ClientSession, type Filter } from "mongodb";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/errors.ts";
import {
  decimal128ToMinor,
  decimalToMinor,
  minorToDecimal128,
} from "../../lib/money.ts";
import { escapeRegex, type AdminListQuery } from "../../lib/query.ts";
import { notFound, parseObjectIdString } from "../../lib/validation.ts";
import { writeAuditLog } from "../admin/audit.service.ts";
import type { AuditActor } from "./stations.service.ts";
import {
  applyActiveFilter,
  assertVersion,
  loadStationMap,
  versionFilter,
} from "./helpers.ts";
import {
  routesCollection,
  schedulesCollection,
  serializeRoute,
  type RouteDoc,
  type RoutePairDoc,
  type RouteStopDoc,
  type StationSummaryDto,
} from "./types.ts";
import type {
  CreateRouteInput,
  RouteStopInput,
  UpdateRouteInput,
} from "./schemas.ts";

interface ValidatedStops {
  stopDocs: RouteStopDoc[];
  pairs: RoutePairDoc[];
  totalDistanceKm: Decimal128;
  stationMap: Map<string, StationSummaryDto>;
}

/** Every ordered station pair (i < j) with cumulative-distance delta. */
function buildPairs(stops: RouteStopDoc[]): RoutePairDoc[] {
  const pairs: RoutePairDoc[] = [];
  for (let fromIdx = 0; fromIdx < stops.length; fromIdx += 1) {
    for (let toIdx = fromIdx + 1; toIdx < stops.length; toIdx += 1) {
      const distance = decimal128ToMinor(stops[toIdx].distanceKm);
      const origin = decimal128ToMinor(stops[fromIdx].distanceKm);
      pairs.push({
        fromStationId: stops[fromIdx].stationId,
        toStationId: stops[toIdx].stationId,
        fromIdx,
        toIdx,
        distanceKm: minorToDecimal128(distance - origin),
      });
    }
  }
  return pairs;
}

/**
 * Validates stop ordering, timing, distance, and station references, then
 * derives the ordered pairs and total distance.
 */
async function validateStops(
  stops: RouteStopInput[],
  session: ClientSession,
): Promise<ValidatedStops> {
  const issues: Array<{ path: string; code: string; message: string }> = [];
  const seenStations = new Map<string, number>();

  stops.forEach((stop, index) => {
    if (stop.sequence !== index) {
      issues.push({
        path: `stops.${index}.sequence`,
        code: "invalid_value",
        message: `Sequence must be ${index} (strictly ascending from 0).`,
      });
    }

    const seenAt = seenStations.get(stop.stationId);
    if (seenAt !== undefined) {
      issues.push({
        path: `stops.${index}.stationId`,
        code: "duplicate",
        message: `Station already appears at stops.${seenAt}.`,
      });
    } else {
      seenStations.set(stop.stationId, index);
    }

    if (stop.departureOffsetMin < stop.arrivalOffsetMin) {
      issues.push({
        path: `stops.${index}.departureOffsetMin`,
        code: "invalid_value",
        message:
          "departureOffsetMin must be greater than or equal to arrivalOffsetMin.",
      });
    }

    if (index > 0) {
      const previous = stops[index - 1];
      if (decimalToMinor(stop.distanceKm) < decimalToMinor(previous.distanceKm)) {
        issues.push({
          path: `stops.${index}.distanceKm`,
          code: "invalid_value",
          message: "distanceKm must not decrease along the route.",
        });
      }
      if (stop.departureOffsetMin < previous.departureOffsetMin) {
        issues.push({
          path: `stops.${index}.departureOffsetMin`,
          code: "invalid_value",
          message: "departureOffsetMin must not decrease along the route.",
        });
      }
      if (stop.arrivalOffsetMin < previous.departureOffsetMin) {
        issues.push({
          path: `stops.${index}.arrivalOffsetMin`,
          code: "invalid_value",
          message:
            "Arrival at this stop cannot be before departure from the previous stop.",
        });
      }
      if (stop.arrivalOffsetMin < previous.arrivalOffsetMin) {
        issues.push({
          path: `stops.${index}.arrivalOffsetMin`,
          code: "invalid_value",
          message: "arrivalOffsetMin must not decrease along the route.",
        });
      }
    }
  });

  const first = stops[0];
  if (first && first.departureOffsetMin !== 0) {
    issues.push({
      path: "stops.0.departureOffsetMin",
      code: "invalid_value",
      message: "The first stop's departureOffsetMin must be 0.",
    });
  }

  const lastIndex = stops.length - 1;
  const last = stops[lastIndex];
  if (last && last.arrivalOffsetMin !== last.departureOffsetMin) {
    issues.push({
      path: `stops.${lastIndex}.departureOffsetMin`,
      code: "invalid_value",
      message: "The last stop's arrivalOffsetMin and departureOffsetMin must be equal.",
    });
  }

  const stationMap = await loadStationMap(
    stops.map((stop) => parseObjectIdString(stop.stationId)),
    session,
  );

  stops.forEach((stop, index) => {
    const station = stationMap.get(stop.stationId);
    if (!station) {
      issues.push({
        path: `stops.${index}.stationId`,
        code: "invalid_value",
        message: "Station does not exist.",
      });
    } else if (!station.active) {
      issues.push({
        path: `stops.${index}.stationId`,
        code: "invalid_value",
        message: `Station ${station.code} is retired and cannot be used on a route.`,
      });
    }
  });

  if (issues.length > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Route stops failed validation.",
      issues,
    );
  }

  const stopDocs: RouteStopDoc[] = stops.map((stop) => ({
    stationId: parseObjectIdString(stop.stationId),
    sequence: stop.sequence,
    distanceKm: Decimal128.fromString(stop.distanceKm),
    arrivalOffsetMin: stop.arrivalOffsetMin,
    departureOffsetMin: stop.departureOffsetMin,
  }));

  return {
    stopDocs,
    pairs: buildPairs(stopDocs),
    totalDistanceKm: stopDocs[stopDocs.length - 1].distanceKm,
    stationMap,
  };
}

export async function listAdminRoutes(query: AdminListQuery) {
  const filter: Filter<RouteDoc> = {};
  applyActiveFilter(filter, query.active);
  if (query.q) {
    filter.name = new RegExp(escapeRegex(query.q), "i");
  }

  const skip = (query.page - 1) * query.limit;
  const [total, docs] = await Promise.all([
    routesCollection.countDocuments(filter),
    routesCollection
      .find(filter)
      .sort({ name: 1, _id: 1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
  ]);

  const stationIds = docs.flatMap((doc) =>
    doc.stops.map((stop) => stop.stationId),
  );
  const stationMap = await loadStationMap(stationIds);

  return {
    items: docs.map((doc) => serializeRoute(doc, stationMap)),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function getAdminRoute(id: ObjectId) {
  const doc = await routesCollection.findOne({ _id: id });
  if (!doc) throw notFound("Route not found.");
  const stationMap = await loadStationMap(doc.stops.map((stop) => stop.stationId));
  return serializeRoute(doc, stationMap);
}

export async function createRoute(input: CreateRouteInput, actor: AuditActor) {
  const now = new Date();
  const routeId = new ObjectId();

  const { doc, stationMap } = await withTransaction(async (session) => {
    const validated = await validateStops(input.stops, session);
    const routeDoc: RouteDoc = {
      _id: routeId,
      name: input.name,
      stops: validated.stopDocs,
      pairs: validated.pairs,
      totalDistanceKm: validated.totalDistanceKm,
      active: input.active ?? true,
      version: 0,
      createdAt: now,
      updatedAt: now,
    };

    await routesCollection.insertOne(routeDoc, { session });
    await writeAuditLog(
      {
        ...actor,
        action: "route.create",
        entityType: "route",
        entityId: routeDoc._id,
        before: null,
        after: serializeRoute(routeDoc, validated.stationMap),
      },
      session,
    );

    return { doc: routeDoc, stationMap: validated.stationMap };
  });

  return serializeRoute(doc, stationMap);
}

export async function updateRoute(
  id: ObjectId,
  input: UpdateRouteInput,
  ifMatch: number | null,
  actor: AuditActor,
) {
  const { updated, stationMap } = await withTransaction(async (session) => {
    const existing = await routesCollection.findOne({ _id: id }, { session });
    if (!existing) throw notFound("Route not found.");

    assertVersion(existing.version, ifMatch, "Route");

    const set: Partial<RouteDoc> = { updatedAt: new Date() };
    let beforeStationMap: Map<string, StationSummaryDto>;
    let afterStationMap: Map<string, StationSummaryDto>;

    if (input.stops !== undefined) {
      const referencing = await schedulesCollection.findOne(
        { routeId: id },
        { session, projection: { _id: 1 } },
      );
      if (referencing) {
        throw new AppError(
          "ROUTE_IN_USE",
          "Route is referenced by a schedule. Stops cannot be changed; create a new route instead.",
        );
      }

      const validated = await validateStops(input.stops, session);
      set.stops = validated.stopDocs;
      set.pairs = validated.pairs;
      set.totalDistanceKm = validated.totalDistanceKm;
      afterStationMap = validated.stationMap;
      beforeStationMap = await loadStationMap(
        existing.stops.map((stop) => stop.stationId),
        session,
      );
    } else {
      // Regenerate derived pairs/total distance on every allowed write.
      const stopDocs = existing.stops as RouteStopDoc[];
      set.pairs = buildPairs(stopDocs);
      if (stopDocs.length > 0) {
        set.totalDistanceKm = stopDocs[stopDocs.length - 1].distanceKm;
      }
      afterStationMap = await loadStationMap(
        stopDocs.map((stop) => stop.stationId),
        session,
      );
      beforeStationMap = afterStationMap;
    }

    if (input.name !== undefined) set.name = input.name;
    if (input.active !== undefined) set.active = input.active;

    const result = await routesCollection.findOneAndUpdate(
      { _id: id, ...versionFilter(ifMatch) },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: "after", session },
    );

    if (!result) {
      if (ifMatch !== null) {
        throw new AppError(
          "VERSION_CONFLICT",
          "Route was modified by someone else. Reload and try again.",
        );
      }
      throw notFound("Route not found.");
    }

    await writeAuditLog(
      {
        ...actor,
        action: "route.update",
        entityType: "route",
        entityId: id,
        before: serializeRoute(existing, beforeStationMap),
        after: serializeRoute(result, afterStationMap),
      },
      session,
    );

    return { updated: result, stationMap: afterStationMap };
  });

  return serializeRoute(updated, stationMap);
}

export async function deleteRoute(id: ObjectId, actor: AuditActor) {
  await withTransaction(async (session) => {
    const existing = await routesCollection.findOne({ _id: id }, { session });
    if (!existing) throw notFound("Route not found.");

    const stationMap = await loadStationMap(
      existing.stops.map((stop) => stop.stationId),
      session,
    );
    const referencing = await schedulesCollection.findOne(
      { routeId: id },
      { session, projection: { _id: 1 } },
    );

    if (referencing) {
      // Never hard-delete a route with schedule history; retire it instead.
      if (existing.active === false) return;
      const retired = await routesCollection.findOneAndUpdate(
        { _id: id },
        {
          $set: { active: false, updatedAt: new Date() },
          $inc: { version: 1 },
        },
        { returnDocument: "after", session },
      );
      await writeAuditLog(
        {
          ...actor,
          action: "route.retire",
          entityType: "route",
          entityId: id,
          before: serializeRoute(existing, stationMap),
          after: retired ? serializeRoute(retired, stationMap) : null,
        },
        session,
      );
      return;
    }

    await routesCollection.deleteOne({ _id: id }, { session });
    await writeAuditLog(
      {
        ...actor,
        action: "route.delete",
        entityType: "route",
        entityId: id,
        before: serializeRoute(existing, stationMap),
        after: null,
      },
      session,
    );
  });
}
