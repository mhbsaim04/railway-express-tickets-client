import { Decimal128, ObjectId, type WithId } from "mongodb";
import { db } from "../../config/db.ts";
import { decimal128ToString } from "../../lib/money.ts";

export const SEAT_CLASSES = ["general", "sleeper", "ac", "business"] as const;
export type SeatClass = (typeof SEAT_CLASSES)[number];

export interface StationDoc {
  _id: ObjectId;
  code: string;
  name: string;
  city: string;
  active: boolean;
  version?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface TrainDoc {
  _id: ObjectId;
  number: string;
  name: string;
  operator?: string;
  active?: boolean;
  version?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CoachLayout {
  rows: number;
  columns: number;
  aisleAfter: number;
}

export interface CoachDoc {
  _id: ObjectId;
  trainId: ObjectId;
  code: string;
  class: SeatClass;
  seatCount: number;
  layout: CoachLayout;
  active: boolean;
  version?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface SeatPosition {
  row: number;
  column: number;
}

export interface SeatDoc {
  _id: ObjectId;
  trainId: ObjectId;
  coachId: ObjectId;
  seatNumber: string;
  class: SeatClass;
  position: SeatPosition;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface RouteStopDoc {
  stationId: ObjectId;
  sequence: number;
  distanceKm: Decimal128;
  arrivalOffsetMin: number;
  departureOffsetMin: number;
}

export interface RoutePairDoc {
  fromStationId: ObjectId;
  toStationId: ObjectId;
  fromIdx: number;
  toIdx: number;
  distanceKm: Decimal128;
}

export interface RouteDoc {
  _id: ObjectId;
  name: string;
  stops: RouteStopDoc[];
  pairs: RoutePairDoc[];
  totalDistanceKm: Decimal128;
  active: boolean;
  version?: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Minimal schedule projection used for reference checks. */
export interface ScheduleRefDoc {
  _id: ObjectId;
  trainId: ObjectId;
  routeId: ObjectId;
}

export const stationsCollection = db.collection<StationDoc>("stations");
export const trainsCollection = db.collection<TrainDoc>("trains");
export const coachesCollection = db.collection<CoachDoc>("coaches");
export const seatsCollection = db.collection<SeatDoc>("seats");
export const routesCollection = db.collection<RouteDoc>("routes");
export const schedulesCollection = db.collection<ScheduleRefDoc>("schedules");

export function toIsoString(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date(0).toISOString();
}

export function toDecimalString(value: Decimal128 | string | undefined): string {
  if (value === undefined || value === null) return "0.00";
  return decimal128ToString(value);
}

export interface PublicStationDto {
  id: string;
  code: string;
  name: string;
  city: string;
  active: boolean;
}

export interface AdminStationDto extends PublicStationDto {
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function serializeStationPublic(
  doc: StationDoc | WithId<StationDoc>,
): PublicStationDto {
  return {
    id: doc._id.toString(),
    code: doc.code,
    name: doc.name,
    city: doc.city,
    active: doc.active !== false,
  };
}

export function serializeStationAdmin(
  doc: StationDoc | WithId<StationDoc>,
): AdminStationDto {
  return {
    ...serializeStationPublic(doc),
    version: doc.version ?? 0,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}

export interface TrainDto {
  id: string;
  number: string;
  name: string;
  operator: string;
  active: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  coachCount?: number;
  activeCoachCount?: number;
}

export function serializeTrain(
  doc: TrainDoc | WithId<TrainDoc>,
  counts?: { coachCount: number; activeCoachCount: number },
): TrainDto {
  return {
    id: doc._id.toString(),
    number: doc.number,
    name: doc.name,
    operator: doc.operator ?? "",
    active: doc.active !== false,
    version: doc.version ?? 0,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
    ...(counts ? counts : {}),
  };
}

export interface CoachDto {
  id: string;
  trainId: string;
  code: string;
  class: SeatClass;
  seatCount: number;
  layout: CoachLayout;
  active: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function serializeCoach(doc: CoachDoc | WithId<CoachDoc>): CoachDto {
  return {
    id: doc._id.toString(),
    trainId: doc.trainId.toString(),
    code: doc.code,
    class: doc.class,
    seatCount: doc.seatCount,
    layout: {
      rows: doc.layout?.rows ?? 0,
      columns: doc.layout?.columns ?? 0,
      aisleAfter: doc.layout?.aisleAfter ?? 0,
    },
    active: doc.active !== false,
    version: doc.version ?? 0,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}

export interface SeatDto {
  id: string;
  trainId: string;
  coachId: string;
  seatNumber: string;
  class: SeatClass;
  position: SeatPosition;
  active: boolean;
}

export function serializeSeat(doc: SeatDoc | WithId<SeatDoc>): SeatDto {
  return {
    id: doc._id.toString(),
    trainId: doc.trainId.toString(),
    coachId: doc.coachId.toString(),
    seatNumber: doc.seatNumber,
    class: doc.class,
    position: { row: doc.position.row, column: doc.position.column },
    active: doc.active !== false,
  };
}

export interface StationSummaryDto {
  id: string;
  code: string;
  name: string;
  city: string;
  active: boolean;
}

export interface RouteDto {
  id: string;
  name: string;
  stops: Array<{
    stationId: string;
    sequence: number;
    distanceKm: string;
    arrivalOffsetMin: number;
    departureOffsetMin: number;
    station: StationSummaryDto | null;
  }>;
  pairs: Array<{
    fromStationId: string;
    toStationId: string;
    fromIdx: number;
    toIdx: number;
    distanceKm: string;
  }>;
  totalDistanceKm: string;
  active: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function serializeRoute(
  doc: RouteDoc | WithId<RouteDoc>,
  stationMap: Map<string, StationSummaryDto>,
): RouteDto {
  return {
    id: doc._id.toString(),
    name: doc.name,
    stops: doc.stops.map((stop) => {
      const stationId = stop.stationId.toString();
      return {
        stationId,
        sequence: stop.sequence,
        distanceKm: toDecimalString(stop.distanceKm),
        arrivalOffsetMin: stop.arrivalOffsetMin,
        departureOffsetMin: stop.departureOffsetMin,
        station: stationMap.get(stationId) ?? null,
      };
    }),
    pairs: doc.pairs.map((pair) => ({
      fromStationId: pair.fromStationId.toString(),
      toStationId: pair.toStationId.toString(),
      fromIdx: pair.fromIdx,
      toIdx: pair.toIdx,
      distanceKm: toDecimalString(pair.distanceKm),
    })),
    totalDistanceKm: toDecimalString(doc.totalDistanceKm),
    active: doc.active !== false,
    version: doc.version ?? 0,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}

export function stationSummaryFromDoc(
  doc: StationDoc | WithId<StationDoc>,
): StationSummaryDto {
  return {
    id: doc._id.toString(),
    code: doc.code,
    name: doc.name,
    city: doc.city,
    active: doc.active !== false,
  };
}
