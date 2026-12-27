import { Decimal128, ObjectId, type WithId } from "mongodb";
import { db } from "../../config/db.ts";
import { decimal128ToString } from "../../lib/money.ts";
import { storedDateToServiceDate } from "../../lib/dates.ts";
import {
  toDecimalString,
  toIsoString,
  type RouteDoc,
  type SeatClass,
  type TrainDoc,
} from "../catalog/types.ts";

export type { SeatClass } from "../catalog/types.ts";
export { SEAT_CLASSES } from "../catalog/types.ts";

export const SCHEDULE_STATUSES = ["scheduled", "cancelled", "completed"] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export type FareByClassDoc = Record<SeatClass, Decimal128>;

export interface ScheduleDoc {
  _id: ObjectId;
  trainId: ObjectId;
  routeId: ObjectId;
  date: Date;
  departureTime: Date;
  arrivalTime: Date;
  status: ScheduleStatus;
  fareByClass: FareByClassDoc;
  currency: string;
  version?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface InventoryIntervalDoc {
  bookingId: ObjectId;
  paymentId: ObjectId | null;
  fromIdx: number;
  toIdx: number;
  status: "held" | "confirmed";
  heldUntil: Date | null;
  createdAt: Date;
  confirmedAt: Date | null;
}

export interface SeatInventoryDoc {
  _id: ObjectId;
  scheduleId: ObjectId;
  seatId: ObjectId;
  trainId: ObjectId;
  coachId: ObjectId;
  class: SeatClass;
  intervals: InventoryIntervalDoc[];
  version?: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Minimal booking projection used for lock/reference checks. */
export interface BookingRefDoc {
  _id: ObjectId;
  scheduleId: ObjectId;
  status: string;
}

export const schedulesCollection = db.collection<ScheduleDoc>("schedules");
export const seatInventoryCollection =
  db.collection<SeatInventoryDoc>("seat_inventory");
export const bookingsCollection = db.collection<BookingRefDoc>("bookings");

export type FareByClassDto = Record<SeatClass, string>;

export function fareByClassToDto(fares: FareByClassDoc): FareByClassDto {
  return {
    general: decimal128ToString(fares.general),
    sleeper: decimal128ToString(fares.sleeper),
    ac: decimal128ToString(fares.ac),
    business: decimal128ToString(fares.business),
  };
}

export interface ScheduleSummaryRefs {
  train: { id: string; number: string; name: string; operator: string };
  route: { id: string; name: string };
}

export interface AdminScheduleDto extends ScheduleSummaryRefs {
  id: string;
  date: string;
  departureTime: string;
  arrivalTime: string;
  durationMin: number;
  status: ScheduleStatus;
  fareByClass: FareByClassDto;
  currency: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  seatsExpected?: number;
  seatsPresent?: number;
  inventorySeeded?: number;
  inventorySeats?: number;
}

export function serializeAdminSchedule(
  doc: ScheduleDoc | WithId<ScheduleDoc>,
  refs: ScheduleSummaryRefs,
  extra?: {
    seatsExpected?: number;
    seatsPresent?: number;
    inventorySeeded?: number;
    inventorySeats?: number;
  },
): AdminScheduleDto {
  return {
    id: doc._id.toString(),
    train: refs.train,
    route: refs.route,
    date: storedDateToServiceDate(doc.date),
    departureTime: toIsoString(doc.departureTime),
    arrivalTime: toIsoString(doc.arrivalTime),
    durationMin: Math.round(
      (new Date(doc.arrivalTime).getTime() -
        new Date(doc.departureTime).getTime()) /
        60_000,
    ),
    status: doc.status,
    fareByClass: fareByClassToDto(doc.fareByClass),
    currency: doc.currency || "BDT",
    version: doc.version ?? 0,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
    ...(extra ?? {}),
  };
}

export function trainRefFromDoc(train: TrainDoc | WithId<TrainDoc>) {
  return {
    id: train._id.toString(),
    number: train.number ?? "",
    name: train.name ?? "",
    operator: train.operator ?? "",
  };
}

export function routeRefFromDoc(route: RouteDoc | WithId<RouteDoc>) {
  return { id: route._id.toString(), name: route.name };
}

export { toDecimalString, toIsoString };
