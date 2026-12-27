import { ObjectId } from "mongodb";
import { AppError } from "../../lib/errors.ts";
import {
  addMinutes,
  dhakaDateString,
  serviceDateToStoredDate,
  storedDateToServiceDate,
  todayDhaka,
} from "../../lib/dates.ts";
import { decimal128ToString, decimalToMinor } from "../../lib/money.ts";
import { notFound, validationError } from "../../lib/validation.ts";
import { loadStationMap } from "../catalog/helpers.ts";
import {
  coachesCollection,
  routesCollection,
  seatsCollection,
  stationsCollection,
  trainsCollection,
  toDecimalString,
  toIsoString,
  type RouteDoc,
  type SeatClass,
  type TrainDoc,
} from "../catalog/types.ts";
import {
  fareByClassToDto,
  schedulesCollection,
  seatInventoryCollection,
  type FareByClassDto,
  type ScheduleDoc,
} from "./types.ts";
import {
  computeAvailability,
  computeSeatTotals,
  seatStatusForSegment,
  type SeatSegmentStatus,
} from "./availability.ts";
import type { ScheduleSearchQuery, ScheduleSeatsQuery } from "./schemas.ts";

export const HOLD_TTL_SECONDS = 600;

function invalidRoute(path: string, message: string): AppError {
  return new AppError("INVALID_ROUTE", message, [
    { path, code: "invalid_value", message },
  ]);
}

interface StationRef {
  code: string;
  name: string;
  city: string;
}

export interface ScheduleSearchItem {
  id: string;
  train: { id: string; number: string; name: string };
  route: {
    id: string;
    name: string;
    origin: StationRef;
    destination: StationRef;
    fromIdx: number;
    toIdx: number;
    distanceKm: string;
  };
  date: string;
  departureTime: string;
  arrivalTime: string;
  durationMin: number;
  status: string;
  fareByClass: FareByClassDto;
  availability: Record<SeatClass, number>;
  seatTotals: Record<SeatClass, number>;
}

export async function searchSchedules(query: ScheduleSearchQuery) {
  if (query.origin === query.destination) {
    throw invalidRoute(
      "destination",
      "Origin and destination must be different stations.",
    );
  }
  const now = new Date();
  if (query.date < todayDhaka(now)) {
    throw new AppError(
      "INVALID_DATE",
      "Journey date must be today or later (Dhaka time).",
      [
        {
          path: "date",
          code: "invalid_value",
          message: "Choose today or a future date.",
        },
      ],
    );
  }

  const origin = await stationsCollection.findOne({
    code: query.origin,
    active: { $ne: false },
  });
  if (!origin) {
    throw invalidRoute("origin", `Unknown station code ${query.origin}.`);
  }
  const destination = await stationsCollection.findOne({
    code: query.destination,
    active: { $ne: false },
  });
  if (!destination) {
    throw invalidRoute(
      "destination",
      `Unknown station code ${query.destination}.`,
    );
  }

  const routes = await routesCollection
    .find({
      active: { $ne: false },
      pairs: {
        $elemMatch: { fromStationId: origin._id, toStationId: destination._id },
      },
    })
    .toArray();
  if (routes.length === 0) {
    throw invalidRoute(
      "destination",
      `No route runs from ${query.origin} to ${query.destination}.`,
    );
  }

  const routeById = new Map(routes.map((route) => [route._id.toString(), route]));
  const pairByRoute = new Map<string, { fromIdx: number; toIdx: number; distanceKm: string }>();
  for (const route of routes) {
    const pair = route.pairs.find(
      (candidate) =>
        candidate.fromStationId.toString() === origin._id.toString() &&
        candidate.toStationId.toString() === destination._id.toString(),
    );
    if (pair) {
      pairByRoute.set(route._id.toString(), {
        fromIdx: pair.fromIdx,
        toIdx: pair.toIdx,
        distanceKm: decimal128ToString(pair.distanceKm),
      });
    }
  }

  const schedules = await schedulesCollection
    .find({
      routeId: { $in: routes.map((route) => route._id) },
      date: serviceDateToStoredDate(query.date),
      status: "scheduled",
      departureTime: { $gt: now },
    })
    .sort({ departureTime: 1, _id: 1 })
    .toArray();

  const trainIds = [
    ...new Set(schedules.map((doc) => doc.trainId.toString())),
  ].map((id) => new ObjectId(id));
  const trains =
    trainIds.length > 0
      ? await trainsCollection.find({ _id: { $in: trainIds } }).toArray()
      : [];
  const trainById = new Map(
    trains.map((train) => [train._id.toString(), train]),
  );

  const inventoryDocs =
    schedules.length > 0
      ? await seatInventoryCollection
          .find({ scheduleId: { $in: schedules.map((doc) => doc._id) } })
          .toArray()
      : [];
  const inventoryBySchedule = new Map<string, typeof inventoryDocs>();
  for (const doc of inventoryDocs) {
    const key = doc.scheduleId.toString();
    const group = inventoryBySchedule.get(key) ?? [];
    group.push(doc);
    inventoryBySchedule.set(key, group);
  }

  interface Candidate {
    item: ScheduleSearchItem;
    segmentDeparture: number;
    fareKey: bigint;
  }

  const candidates: Candidate[] = [];
  for (const schedule of schedules) {
    const route = routeById.get(schedule.routeId.toString());
    const pair = pairByRoute.get(schedule.routeId.toString());
    const train = trainById.get(schedule.trainId.toString());
    if (!route || !pair || !train || train.active === false) continue;

    const fromStop = route.stops[pair.fromIdx];
    const toStop = route.stops[pair.toIdx];
    if (!fromStop || !toStop) continue;

    const docsForSchedule = inventoryBySchedule.get(schedule._id.toString()) ?? [];
    const availability = computeAvailability(
      docsForSchedule,
      pair.fromIdx,
      pair.toIdx,
      now,
    );
    const seatTotals = computeSeatTotals(docsForSchedule);

    const fares = fareByClassToDto(schedule.fareByClass);
    let fareKey: bigint;
    if (query.class) {
      fareKey = decimalToMinor(fares[query.class]);
    } else {
      const availableFares = (Object.keys(fares) as SeatClass[])
        .filter((seatClass) => availability[seatClass] > 0)
        .map((seatClass) => decimalToMinor(fares[seatClass]));
      const allFares = (Object.values(fares) as string[]).map(decimalToMinor);
      fareKey = (availableFares.length > 0 ? availableFares : allFares).reduce(
        (min, value) => (value < min ? value : min),
      );
    }

    const segmentDeparture = addMinutes(
      new Date(schedule.departureTime),
      fromStop.departureOffsetMin,
    );
    const segmentArrival = addMinutes(
      new Date(schedule.departureTime),
      toStop.arrivalOffsetMin,
    );

    candidates.push({
      fareKey,
      segmentDeparture: segmentDeparture.getTime(),
      item: {
        id: schedule._id.toString(),
        train: {
          id: train._id.toString(),
          number: train.number ?? "",
          name: train.name ?? "",
        },
        route: {
          id: route._id.toString(),
          name: route.name,
          origin: {
            code: origin.code,
            name: origin.name,
            city: origin.city,
          },
          destination: {
            code: destination.code,
            name: destination.name,
            city: destination.city,
          },
          fromIdx: pair.fromIdx,
          toIdx: pair.toIdx,
          distanceKm: pair.distanceKm,
        },
        date: storedDateToServiceDate(schedule.date),
        departureTime: segmentDeparture.toISOString(),
        arrivalTime: segmentArrival.toISOString(),
        durationMin: Math.round(
          (segmentArrival.getTime() - segmentDeparture.getTime()) / 60_000,
        ),
        status: schedule.status,
        fareByClass: fares,
        availability,
        seatTotals,
      },
    });
  }

  // Approved filters: class availability, then passenger count (enough seats
  // in the selected class, or in any single class when no class is chosen).
  const filtered = candidates.filter(({ item }) => {
    if (query.class && item.availability[query.class] <= 0) return false;
    if (query.passengers !== undefined) {
      if (query.class) {
        return item.availability[query.class] >= query.passengers;
      }
      const best = Math.max(...Object.values(item.availability));
      return best >= query.passengers;
    }
    return true;
  });

  const sort = query.sort;
  filtered.sort((a, b) => {
    let comparison = 0;
    switch (sort) {
      case "departureDesc":
        comparison = b.segmentDeparture - a.segmentDeparture;
        break;
      case "durationAsc":
        comparison = a.item.durationMin - b.item.durationMin;
        break;
      case "fareAsc":
        comparison = a.fareKey < b.fareKey ? -1 : a.fareKey > b.fareKey ? 1 : 0;
        break;
      case "fareDesc":
        comparison = a.fareKey < b.fareKey ? 1 : a.fareKey > b.fareKey ? -1 : 0;
        break;
      default:
        comparison = a.segmentDeparture - b.segmentDeparture;
    }
    if (comparison !== 0) return comparison;
    return a.item.id.localeCompare(b.item.id);
  });

  const total = filtered.length;
  const skip = (query.page - 1) * query.limit;
  const items = filtered.slice(skip, skip + query.limit).map((entry) => entry.item);

  return { items, total, page: query.page, limit: query.limit };
}

function parseScheduleId(raw: string): ObjectId {
  if (!/^[0-9a-f]{24}$/.test(raw)) {
    throw validationError("Schedule id is invalid.", [
      {
        path: "id",
        code: "invalid_format",
        message: "Schedule id must be a 24-character id.",
      },
    ]);
  }
  return new ObjectId(raw);
}

interface LoadedSchedule {
  schedule: ScheduleDoc;
  train: TrainDoc;
  route: RouteDoc;
}

async function loadScheduleOr404(rawId: string): Promise<LoadedSchedule> {
  const id = parseScheduleId(rawId);
  const schedule = await schedulesCollection.findOne({ _id: id });
  if (!schedule) throw notFound("Schedule not found.");
  const [train, route] = await Promise.all([
    trainsCollection.findOne({ _id: schedule.trainId }),
    routesCollection.findOne({ _id: schedule.routeId }),
  ]);
  if (!train || !route || train.active === false || route.active === false) {
    throw notFound("Schedule not found.");
  }
  return { schedule, train, route };
}

export interface ScheduleDetailDto {
  id: string;
  status: string;
  date: string;
  departureTime: string;
  arrivalTime: string;
  durationMin: number;
  train: { id: string; number: string; name: string; operator: string };
  route: {
    id: string;
    name: string;
    totalDistanceKm: string;
    stops: Array<{
      idx: number;
      stationId: string;
      station: { id: string; code: string; name: string; city: string } | null;
      arrivalOffsetMin: number;
      departureOffsetMin: number;
      distanceKm: string;
    }>;
  };
  fareByClass: FareByClassDto;
  currency: string;
  coaches: Array<{
    id: string;
    code: string;
    class: SeatClass;
    seatCount: number;
    layout: { rows: number; columns: number; aisleAfter: number };
    active: boolean;
  }>;
}

export async function getScheduleDetail(rawId: string): Promise<ScheduleDetailDto> {
  const { schedule, train, route } = await loadScheduleOr404(rawId);

  const stationMap = await loadStationMap(
    route.stops.map((stop) => stop.stationId),
  );
  const coaches = await coachesCollection
    .find({ trainId: train._id, active: { $ne: false } })
    .sort({ code: 1, _id: 1 })
    .toArray();

  return {
    id: schedule._id.toString(),
    status: schedule.status,
    date: storedDateToServiceDate(schedule.date),
    departureTime: toIsoString(schedule.departureTime),
    arrivalTime: toIsoString(schedule.arrivalTime),
    durationMin: Math.round(
      (new Date(schedule.arrivalTime).getTime() -
        new Date(schedule.departureTime).getTime()) /
        60_000,
    ),
    train: {
      id: train._id.toString(),
      number: train.number ?? "",
      name: train.name ?? "",
      operator: train.operator ?? "",
    },
    route: {
      id: route._id.toString(),
      name: route.name,
      totalDistanceKm: toDecimalString(route.totalDistanceKm),
      stops: route.stops.map((stop) => {
        const stationId = stop.stationId.toString();
        const station = stationMap.get(stationId);
        return {
          idx: stop.sequence,
          stationId,
          station: station
            ? {
                id: station.id,
                code: station.code,
                name: station.name,
                city: station.city,
              }
            : null,
          arrivalOffsetMin: stop.arrivalOffsetMin,
          departureOffsetMin: stop.departureOffsetMin,
          distanceKm: toDecimalString(stop.distanceKm),
        };
      }),
    },
    fareByClass: fareByClassToDto(schedule.fareByClass),
    currency: schedule.currency || "BDT",
    coaches: coaches.map((coach) => ({
      id: coach._id.toString(),
      code: coach.code,
      class: coach.class,
      seatCount: coach.seatCount,
      layout: {
        rows: coach.layout?.rows ?? 0,
        columns: coach.layout?.columns ?? 0,
        aisleAfter: coach.layout?.aisleAfter ?? 0,
      },
      active: coach.active !== false,
    })),
  };
}

export interface ScheduleSeatsDto {
  scheduleId: string;
  fromIdx: number;
  toIdx: number;
  asOf: string;
  holdTtlSeconds: number;
  coaches: Array<{
    id: string;
    code: string;
    class: SeatClass;
    layout: { rows: number; columns: number; aisleAfter: number };
    seats: Array<{
      id: string;
      number: string;
      position: { row: number; column: number };
      status: SeatSegmentStatus;
      fare: string;
    }>;
  }>;
  availability: Partial<Record<SeatClass, number>>;
}

export async function getScheduleSeats(
  rawId: string,
  query: ScheduleSeatsQuery,
): Promise<ScheduleSeatsDto> {
  const { schedule, route } = await loadScheduleOr404(rawId);

  const lastIdx = route.stops.length - 1;
  const issues: Array<{ path: string; code: string; message: string }> = [];
  if (query.fromIdx < 0 || query.fromIdx >= lastIdx) {
    issues.push({
      path: "fromIdx",
      code: "invalid_value",
      message: `fromIdx must be between 0 and ${lastIdx - 1}.`,
    });
  }
  if (query.toIdx <= query.fromIdx || query.toIdx > lastIdx) {
    issues.push({
      path: "toIdx",
      code: "invalid_value",
      message: `toIdx must be greater than fromIdx and at most ${lastIdx}.`,
    });
  }
  if (issues.length > 0) {
    throw new AppError("INVALID_SEGMENT", "The requested segment is outside the route.", issues);
  }

  const now = new Date();
  if (
    schedule.status !== "scheduled" ||
    new Date(schedule.departureTime).getTime() <= now.getTime()
  ) {
    throw new AppError(
      "SCHEDULE_NOT_BOOKABLE",
      "This schedule is no longer bookable.",
    );
  }

  const coachFilter: Record<string, unknown> = {
    trainId: schedule.trainId,
    active: { $ne: false },
  };
  if (query.class) coachFilter.class = query.class;
  const coaches = await coachesCollection
    .find(coachFilter)
    .sort({ code: 1, _id: 1 })
    .toArray();

  const fares = fareByClassToDto(schedule.fareByClass);
  const availability: Partial<Record<SeatClass, number>> = {};
  const coachDtos: ScheduleSeatsDto["coaches"] = [];
  let missingInventory = false;

  for (const coach of coaches) {
    const seats = await seatsCollection
      .find({ coachId: coach._id, active: { $ne: false } })
      .sort({ "position.row": 1, "position.column": 1, _id: 1 })
      .toArray();

    if (seats.length > 0) {
      const docs = await seatInventoryCollection
        .find({
          scheduleId: schedule._id,
          seatId: { $in: seats.map((seat) => seat._id) },
        })
        .toArray();
      const docBySeatId = new Map(
        docs.map((doc) => [doc.seatId.toString(), doc]),
      );
      if (docs.length < seats.length) missingInventory = true;

      let availableCount = 0;
      const seatDtos = seats.map((seat) => {
        const doc = docBySeatId.get(seat._id.toString());
        const status = doc
          ? seatStatusForSegment(doc.intervals, query.fromIdx, query.toIdx, now)
          : "available";
        if (status === "available") availableCount += 1;
        return {
          id: seat._id.toString(),
          number: seat.seatNumber,
          position: { row: seat.position.row, column: seat.position.column },
          status,
          fare: fares[seat.class],
        };
      });
      availability[coach.class] = (availability[coach.class] ?? 0) + availableCount;
      coachDtos.push({
        id: coach._id.toString(),
        code: coach.code,
        class: coach.class,
        layout: {
          rows: coach.layout?.rows ?? 0,
          columns: coach.layout?.columns ?? 0,
          aisleAfter: coach.layout?.aisleAfter ?? 0,
        },
        seats: seatDtos,
      });
    } else {
      coachDtos.push({
        id: coach._id.toString(),
        code: coach.code,
        class: coach.class,
        layout: {
          rows: coach.layout?.rows ?? 0,
          columns: coach.layout?.columns ?? 0,
          aisleAfter: coach.layout?.aisleAfter ?? 0,
        },
        seats: [],
      });
    }
  }

  if (missingInventory) {
    throw new AppError(
      "INVENTORY_NOT_SEEDED",
      "Seat inventory is incomplete for this schedule; an admin must repair it before seats can be shown.",
    );
  }

  return {
    scheduleId: schedule._id.toString(),
    fromIdx: query.fromIdx,
    toIdx: query.toIdx,
    asOf: now.toISOString(),
    holdTtlSeconds: HOLD_TTL_SECONDS,
    coaches: coachDtos,
    availability,
  };
}
