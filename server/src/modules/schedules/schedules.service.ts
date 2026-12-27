import { Decimal128, ObjectId, type ClientSession, type Filter } from "mongodb";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/errors.ts";
import { escapeRegex } from "../../lib/query.ts";
import {
  addMinutes,
  dhakaDateString,
  serviceDateToStoredDate,
  todayDhaka,
} from "../../lib/dates.ts";
import { notFound, validationError } from "../../lib/validation.ts";
import { writeAuditLog } from "../admin/audit.service.ts";
import type { AuditActor } from "../catalog/stations.service.ts";
import {
  assertVersion,
  translateDuplicateKey,
  versionFilter,
} from "../catalog/helpers.ts";
import {
  routesCollection,
  trainsCollection,
  coachesCollection,
  seatsCollection,
  type RouteDoc,
  type TrainDoc,
} from "../catalog/types.ts";
import {
  bookingsCollection,
  fareByClassToDto,
  routeRefFromDoc,
  schedulesCollection,
  seatInventoryCollection,
  serializeAdminSchedule,
  trainRefFromDoc,
  type FareByClassDoc,
  type ScheduleDoc,
  type ScheduleSummaryRefs,
} from "./types.ts";
import { seedScheduleInventory } from "./inventory.ts";
import type {
  AdminSchedulesQuery,
  CreateScheduleInput,
  FareByClassInput,
  UpdateScheduleInput,
} from "./schemas.ts";

function faresToDoc(input: FareByClassInput): FareByClassDoc {
  return {
    general: Decimal128.fromString(input.general),
    sleeper: Decimal128.fromString(input.sleeper),
    ac: Decimal128.fromString(input.ac),
    business: Decimal128.fromString(input.business),
  };
}

function faresEqual(doc: FareByClassDoc, input: FareByClassInput): boolean {
  const dto = fareByClassToDto(doc);
  return (
    dto.general === input.general &&
    dto.sleeper === input.sleeper &&
    dto.ac === input.ac &&
    dto.business === input.business
  );
}

async function loadTrain(
  trainId: ObjectId,
  session?: ClientSession,
): Promise<TrainDoc> {
  const train = await trainsCollection.findOne({ _id: trainId }, { session });
  if (!train) throw notFound("Train not found.");
  return train;
}

async function loadRoute(
  routeId: ObjectId,
  session?: ClientSession,
): Promise<RouteDoc> {
  const route = await routesCollection.findOne({ _id: routeId }, { session });
  if (!route) throw notFound("Route not found.");
  return route;
}

function refsFor(train: TrainDoc, route: RouteDoc): ScheduleSummaryRefs {
  return { train: trainRefFromDoc(train), route: routeRefFromDoc(route) };
}

async function assertNoOverlap(
  params: {
    trainId: ObjectId;
    departureTime: Date;
    arrivalTime: Date;
    excludeId?: ObjectId;
    session?: ClientSession;
  },
): Promise<void> {
  const filter: Filter<ScheduleDoc> = {
    trainId: params.trainId,
    status: { $ne: "cancelled" },
    departureTime: { $lt: params.arrivalTime },
    arrivalTime: { $gt: params.departureTime },
  };
  if (params.excludeId) filter._id = { $ne: params.excludeId };
  const overlapping = await schedulesCollection.findOne(filter, {
    session: params.session,
    projection: { _id: 1 },
  });
  if (overlapping) {
    throw new AppError(
      "CONFLICT",
      "Train already has a schedule overlapping this time window.",
      [
        {
          path: "departureTime",
          code: "overlap",
          message: "This train already runs during the requested departure/arrival window.",
        },
      ],
    );
  }
}

interface InventoryCounts {
  expectedByTrain: Map<string, number>;
  presentBySchedule: Map<string, number>;
}

async function inventoryCountsFor(
  schedules: ScheduleDoc[],
): Promise<InventoryCounts> {
  const expectedByTrain = new Map<string, number>();
  const presentBySchedule = new Map<string, number>();
  if (schedules.length === 0) return { expectedByTrain, presentBySchedule };

  const trainIds = [...new Set(schedules.map((doc) => doc.trainId.toString()))].map(
    (id) => new ObjectId(id),
  );
  const coaches = await coachesCollection
    .find(
      { trainId: { $in: trainIds }, active: { $ne: false } },
      { projection: { _id: 1, trainId: 1 } },
    )
    .toArray();
  if (coaches.length > 0) {
    const coachToTrain = new Map(
      coaches.map((coach) => [coach._id.toString(), coach.trainId.toString()]),
    );
    const rows = await seatsCollection
      .aggregate<{ _id: ObjectId; count: number }>([
        {
          $match: {
            coachId: { $in: coaches.map((coach) => coach._id) },
            active: { $ne: false },
          },
        },
        { $group: { _id: "$coachId", count: { $sum: 1 } } },
      ])
      .toArray();
    for (const row of rows) {
      const trainKey = coachToTrain.get(row._id.toString());
      if (trainKey) {
        expectedByTrain.set(trainKey, (expectedByTrain.get(trainKey) ?? 0) + row.count);
      }
    }
  }

  const presentRows = await seatInventoryCollection
    .aggregate<{ _id: ObjectId; count: number }>([
      { $match: { scheduleId: { $in: schedules.map((doc) => doc._id) } } },
      { $group: { _id: "$scheduleId", count: { $sum: 1 } } },
    ])
    .toArray();
  for (const row of presentRows) {
    presentBySchedule.set(row._id.toString(), row.count);
  }

  return { expectedByTrain, presentBySchedule };
}

async function loadRefsForSchedules(
  schedules: ScheduleDoc[],
): Promise<Map<string, ScheduleSummaryRefs>> {
  const map = new Map<string, ScheduleSummaryRefs>();
  if (schedules.length === 0) return map;
  const trainIds = [...new Set(schedules.map((doc) => doc.trainId.toString()))].map(
    (id) => new ObjectId(id),
  );
  const routeIds = [...new Set(schedules.map((doc) => doc.routeId.toString()))].map(
    (id) => new ObjectId(id),
  );
  const [trains, routes] = await Promise.all([
    trainsCollection.find({ _id: { $in: trainIds } }).toArray(),
    routesCollection.find({ _id: { $in: routeIds } }).toArray(),
  ]);
  const trainById = new Map(trains.map((train) => [train._id.toString(), train]));
  const routeById = new Map(routes.map((route) => [route._id.toString(), route]));
  for (const doc of schedules) {
    const train = trainById.get(doc.trainId.toString());
    const route = routeById.get(doc.routeId.toString());
    if (train && route) map.set(doc._id.toString(), refsFor(train, route));
  }
  return map;
}

async function serializeMany(
  schedules: ScheduleDoc[],
  extra?: (doc: ScheduleDoc) => { inventorySeeded?: number; inventorySeats?: number },
) {
  const [refs, counts] = await Promise.all([
    loadRefsForSchedules(schedules),
    inventoryCountsFor(schedules),
  ]);
  return schedules.map((doc) => {
    const scheduleRefs = refs.get(doc._id.toString());
    if (!scheduleRefs) throw notFound("Schedule train or route not found.");
    return serializeAdminSchedule(doc, scheduleRefs, {
      seatsExpected: counts.expectedByTrain.get(doc.trainId.toString()) ?? 0,
      seatsPresent: counts.presentBySchedule.get(doc._id.toString()) ?? 0,
      ...(extra ? extra(doc) : {}),
    });
  });
}

export async function listAdminSchedules(query: AdminSchedulesQuery) {
  const filter: Filter<ScheduleDoc> = {};
  if (query.status) filter.status = query.status;
  if (query.date) filter.date = serviceDateToStoredDate(query.date);
  if (query.trainId) filter.trainId = new ObjectId(query.trainId);
  if (query.routeId) filter.routeId = new ObjectId(query.routeId);

  if (query.q) {
    const pattern = new RegExp(escapeRegex(query.q), "i");
    const [trains, routes] = await Promise.all([
      trainsCollection
        .find(
          { $or: [{ number: pattern }, { name: pattern }, { operator: pattern }] },
          { projection: { _id: 1 } },
        )
        .toArray(),
      routesCollection
        .find({ name: pattern }, { projection: { _id: 1 } })
        .toArray(),
    ]);
    const or: Filter<ScheduleDoc>[] = [];
    if (trains.length > 0) {
      or.push({ trainId: { $in: trains.map((train) => train._id) } });
    }
    if (routes.length > 0) {
      or.push({ routeId: { $in: routes.map((route) => route._id) } });
    }
    if (or.length === 0) {
      filter._id = { $in: [] };
    } else {
      filter.$or = or;
    }
  }

  const skip = (query.page - 1) * query.limit;
  const [total, docs] = await Promise.all([
    schedulesCollection.countDocuments(filter),
    schedulesCollection
      .find(filter)
      .sort({ date: 1, departureTime: 1, _id: 1 })
      .skip(skip)
      .limit(query.limit)
      .toArray(),
  ]);

  return {
    items: await serializeMany(docs),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function getAdminSchedule(id: ObjectId) {
  const doc = await schedulesCollection.findOne({ _id: id });
  if (!doc) throw notFound("Schedule not found.");
  const [serialized] = await serializeMany([doc]);
  return serialized!;
}

export async function createSchedule(
  input: CreateScheduleInput,
  actor: AuditActor,
) {
  const id = new ObjectId();

  let created: ScheduleDoc;
  let refs: ScheduleSummaryRefs;
  let seed: { seatsExpected: number; seatsPresent: number; created: number };

  try {
    const outcome = await withTransaction(async (session) => {
      const train = await loadTrain(new ObjectId(input.trainId), session);
      const route = await loadRoute(new ObjectId(input.routeId), session);

      if (train.active === false) {
        throw validationError("Cannot schedule a retired train.", [
          {
            path: "trainId",
            code: "invalid_value",
            message: "Train is retired and cannot be scheduled.",
          },
        ]);
      }
      if (route.active === false) {
        throw validationError("Cannot schedule on a retired route.", [
          {
            path: "routeId",
            code: "invalid_value",
            message: "Route is retired and cannot be scheduled.",
          },
        ]);
      }

      const now = new Date();
      if (input.date < todayDhaka(now)) {
        throw validationError("Schedule date must be today or later.", [
          {
            path: "date",
            code: "invalid_value",
            message: "Choose today or a future date (Dhaka time).",
          },
        ]);
      }
      if (input.departureTime.getTime() <= now.getTime()) {
        throw validationError("Departure must be in the future.", [
          {
            path: "departureTime",
            code: "invalid_value",
            message: "Departure time must be in the future.",
          },
        ]);
      }
      if (dhakaDateString(input.departureTime) !== input.date) {
        throw validationError("Service date does not match departure time.", [
          {
            path: "date",
            code: "invalid_value",
            message:
              "date must be the Dhaka calendar date of departureTime.",
          },
        ]);
      }

      const lastStop = route.stops[route.stops.length - 1];
      if (!lastStop) throw notFound("Route not found.");
      const arrivalTime = addMinutes(
        input.departureTime,
        lastStop.arrivalOffsetMin,
      );
      if (arrivalTime.getTime() <= input.departureTime.getTime()) {
        throw validationError("Route duration must be positive.", [
          {
            path: "departureTime",
            code: "invalid_value",
            message: "The route arrives at its origin departure time; pick another route.",
          },
        ]);
      }

      await assertNoOverlap({
        trainId: train._id,
        departureTime: input.departureTime,
        arrivalTime,
        session,
      });

      const doc: ScheduleDoc = {
        _id: id,
        trainId: train._id,
        routeId: route._id,
        date: serviceDateToStoredDate(input.date),
        departureTime: input.departureTime,
        arrivalTime,
        status: "scheduled",
        fareByClass: faresToDoc(input.fareByClass),
        currency: "BDT",
        version: 0,
        createdAt: now,
        updatedAt: now,
      };

      await schedulesCollection.insertOne(doc, { session });
      const seedResult = await seedScheduleInventory(id, train._id, session);
      const scheduleRefs = refsFor(train, route);

      await writeAuditLog(
        {
          ...actor,
          action: "schedule.create",
          entityType: "schedule",
          entityId: id,
          before: null,
          after: {
            ...serializeAdminSchedule(doc, scheduleRefs),
            inventorySeeded: seedResult.created,
            inventorySeats: seedResult.seatsPresent,
          },
        },
        session,
      );

      return { doc, refs: scheduleRefs, seed: seedResult };
    });
    created = outcome.doc;
    refs = outcome.refs;
    seed = outcome.seed;
  } catch (error) {
    const conflict = translateDuplicateKey(
      error,
      "A schedule already departs at this time for this train.",
      "departureTime",
    );
    if (conflict) throw conflict;
    throw error;
  }

  return serializeAdminSchedule(created, refs, {
    seatsExpected: seed.seatsExpected,
    seatsPresent: seed.seatsPresent,
    inventorySeeded: seed.created,
    inventorySeats: seed.seatsPresent,
  });
}

export async function updateSchedule(
  id: ObjectId,
  input: UpdateScheduleInput,
  ifMatch: number | null,
  actor: AuditActor,
) {
  const updated = await withTransaction(async (session) => {
    const existing = await schedulesCollection.findOne({ _id: id }, { session });
    if (!existing) throw notFound("Schedule not found.");

    assertVersion(existing.version, ifMatch, "Schedule");

    const train = await loadTrain(existing.trainId, session);
    const route = await loadRoute(existing.routeId, session);
    const scheduleRefs = refsFor(train, route);

    const fareChanged =
      input.fareByClass !== undefined &&
      !faresEqual(existing.fareByClass, input.fareByClass);
    const departureChanged =
      input.departureTime !== undefined &&
      input.departureTime.getTime() !==
        new Date(existing.departureTime).getTime();
    const arrivalChanged =
      input.arrivalTime !== undefined &&
      input.arrivalTime.getTime() !== new Date(existing.arrivalTime).getTime();
    const timeChanged = departureChanged || arrivalChanged;
    const statusChanged =
      input.status !== undefined && input.status !== existing.status;

    const existingBooking = await bookingsCollection.findOne(
      { scheduleId: id },
      { session, projection: { _id: 1 } },
    );
    const hasBookings = existingBooking !== null;

    if (existing.status === "cancelled" && (timeChanged || fareChanged || statusChanged)) {
      throw new AppError(
        "SCHEDULE_LOCKED",
        "Cancelled schedules cannot be edited.",
      );
    }

    if (hasBookings) {
      if (timeChanged || fareChanged) {
        throw new AppError(
          "SCHEDULE_LOCKED",
          "Schedule has bookings; times and fares are locked.",
        );
      }
      if (
        statusChanged &&
        !(existing.status === "scheduled" && input.status === "completed")
      ) {
        throw new AppError(
          "SCHEDULE_LOCKED",
          "Schedule has bookings; use the cancel endpoint to cancel it.",
        );
      }
    } else if (statusChanged && input.status === "cancelled") {
      throw new AppError(
        "SCHEDULE_LOCKED",
        "Use POST /api/v1/admin/schedules/:id/cancel with a reason to cancel a schedule.",
      );
    }

    const now = new Date();
    const set: Partial<ScheduleDoc> = { updatedAt: now };

    let effectiveDeparture = new Date(existing.departureTime);
    let effectiveArrival = new Date(existing.arrivalTime);

    if (departureChanged && input.departureTime) {
      if (input.departureTime.getTime() <= now.getTime()) {
        throw validationError("Departure must be in the future.", [
          {
            path: "departureTime",
            code: "invalid_value",
            message: "Departure time must be in the future.",
          },
        ]);
      }
      effectiveDeparture = input.departureTime;
      const lastStop = route.stops[route.stops.length - 1];
      if (!lastStop) throw notFound("Route not found.");
      effectiveArrival = arrivalChanged && input.arrivalTime
        ? input.arrivalTime
        : addMinutes(effectiveDeparture, lastStop.arrivalOffsetMin);
    } else if (arrivalChanged && input.arrivalTime) {
      effectiveArrival = input.arrivalTime;
    }

    if (effectiveArrival.getTime() <= effectiveDeparture.getTime()) {
      throw validationError("Arrival must be after departure.", [
        {
          path: "arrivalTime",
          code: "invalid_value",
          message: "arrivalTime must be after departureTime.",
        },
      ]);
    }

    if (timeChanged) {
      await assertNoOverlap({
        trainId: train._id,
        departureTime: effectiveDeparture,
        arrivalTime: effectiveArrival,
        excludeId: id,
        session,
      });
      set.departureTime = effectiveDeparture;
      set.arrivalTime = effectiveArrival;
      set.date = serviceDateToStoredDate(dhakaDateString(effectiveDeparture));
    }

    if (fareChanged && input.fareByClass) {
      set.fareByClass = faresToDoc(input.fareByClass);
    }
    if (statusChanged && input.status) {
      set.status = input.status;
    }

    const result = await schedulesCollection.findOneAndUpdate(
      { _id: id, ...versionFilter(ifMatch) },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: "after", session },
    );

    if (!result) {
      if (ifMatch !== null) {
        throw new AppError(
          "VERSION_CONFLICT",
          "Schedule was modified by someone else. Reload and try again.",
        );
      }
      throw notFound("Schedule not found.");
    }

    await writeAuditLog(
      {
        ...actor,
        action: "schedule.update",
        entityType: "schedule",
        entityId: id,
        before: serializeAdminSchedule(existing, scheduleRefs),
        after: serializeAdminSchedule(result, scheduleRefs),
      },
      session,
    );

    return result;
  });

  const [serialized] = await serializeMany([updated]);
  return serialized!;
}

export interface PublishResult {
  scheduleId: string;
  status: string;
  seatsExpected: number;
  seatsPresent: number;
  created: number;
}

async function seedAndReport(
  id: ObjectId,
  actor: AuditActor,
  action: "schedule.publish" | "schedule.repair",
): Promise<PublishResult> {
  const schedule = await schedulesCollection.findOne({ _id: id });
  if (!schedule) throw notFound("Schedule not found.");
  if (schedule.status !== "scheduled") {
    throw new AppError(
      "SCHEDULE_NOT_SCHEDULED",
      "Only scheduled schedules can be published or repaired.",
    );
  }

  const seed = await seedScheduleInventory(id, schedule.trainId);
  const result: PublishResult = {
    scheduleId: id.toString(),
    status: schedule.status,
    seatsExpected: seed.seatsExpected,
    seatsPresent: seed.seatsPresent,
    created: seed.created,
  };

  await writeAuditLog({
    ...actor,
    action,
    entityType: "schedule",
    entityId: id,
    before: null,
    after: result,
  });

  return result;
}

export async function publishSchedule(id: ObjectId, actor: AuditActor) {
  return seedAndReport(id, actor, "schedule.publish");
}

export async function repairSchedule(id: ObjectId, actor: AuditActor) {
  return seedAndReport(id, actor, "schedule.repair");
}

export interface CancelResult {
  jobId: string;
  scheduleId: string;
  status: "cancelling";
  confirmedBookings: number;
  heldBookings: number;
  refundsQueued: number;
}

export async function cancelSchedule(
  id: ObjectId,
  reason: string,
  actor: AuditActor,
): Promise<CancelResult> {
  const result = await withTransaction(async (session) => {
    const existing = await schedulesCollection.findOne({ _id: id }, { session });
    if (!existing) throw notFound("Schedule not found.");
    if (existing.status === "cancelled") {
      throw new AppError(
        "SCHEDULE_ALREADY_CANCELLED",
        "Schedule is already cancelled.",
      );
    }
    if (existing.status !== "scheduled") {
      throw new AppError(
        "SCHEDULE_NOT_SCHEDULED",
        "Only a scheduled schedule can be cancelled.",
      );
    }

    const [heldBookings, confirmedBookings] = await Promise.all([
      bookingsCollection.countDocuments(
        { scheduleId: id, status: "held" },
        { session },
      ),
      bookingsCollection.countDocuments(
        { scheduleId: id, status: "confirmed" },
        { session },
      ),
    ]);

    const now = new Date();
    const cancelled = await schedulesCollection.findOneAndUpdate(
      { _id: id, status: "scheduled" },
      { $set: { status: "cancelled", updatedAt: now }, $inc: { version: 1 } },
      { returnDocument: "after", session },
    );
    if (!cancelled) {
      throw new AppError(
        "SCHEDULE_ALREADY_CANCELLED",
        "Schedule is already cancelled.",
      );
    }

    await writeAuditLog(
      {
        ...actor,
        action: "schedule.cancel",
        entityType: "schedule",
        entityId: id,
        before: { status: existing.status },
        after: { status: "cancelled" },
        reason,
      },
      session,
    );

    // Bookings/payments land in a later stage; until then both counts are 0
    // and cancellation is a synchronous status transition. The 202 summary
    // shape matches the approved contract, including `refundsQueued` for
    // confirmed (paid) bookings once payments exist.
    return {
      jobId: new ObjectId().toString(),
      scheduleId: id.toString(),
      status: "cancelling" as const,
      confirmedBookings,
      heldBookings,
      refundsQueued: confirmedBookings,
    };
  });

  return result;
}
