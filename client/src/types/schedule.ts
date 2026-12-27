import type { CoachLayout, SeatClass } from "@/types/catalog";

export type { SeatClass } from "@/types/catalog";

export type FareByClass = Record<SeatClass, string>;
export type ClassCounts = Record<SeatClass, number>;

export type ScheduleSort =
  | "departureAsc"
  | "departureDesc"
  | "durationAsc"
  | "fareAsc"
  | "fareDesc";

export interface ScheduleSearchParams {
  origin: string;
  destination: string;
  date: string;
  class?: SeatClass;
  passengers?: number;
  sort?: ScheduleSort;
  page?: number;
  limit?: number;
}

export interface ScheduleSearchStationRef {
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
    origin: ScheduleSearchStationRef;
    destination: ScheduleSearchStationRef;
    fromIdx: number;
    toIdx: number;
    distanceKm: string;
  };
  date: string;
  departureTime: string;
  arrivalTime: string;
  durationMin: number;
  status: string;
  fareByClass: FareByClass;
  availability: ClassCounts;
  seatTotals: ClassCounts;
}

export interface ScheduleDetailStation {
  id: string;
  code: string;
  name: string;
  city: string;
}

export interface ScheduleDetailStop {
  idx: number;
  stationId: string;
  station: ScheduleDetailStation | null;
  arrivalOffsetMin: number;
  departureOffsetMin: number;
  distanceKm: string;
}

export interface ScheduleCoachSummary {
  id: string;
  code: string;
  class: SeatClass;
  seatCount: number;
  layout: CoachLayout;
  active: boolean;
}

export interface ScheduleDetail {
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
    stops: ScheduleDetailStop[];
  };
  fareByClass: FareByClass;
  currency: string;
  coaches: ScheduleCoachSummary[];
}

export type SeatSegmentStatus = "available" | "held" | "booked";

export interface ScheduleSeat {
  id: string;
  number: string;
  position: { row: number; column: number };
  status: SeatSegmentStatus;
  fare: string;
}

export interface ScheduleSeatsCoach {
  id: string;
  code: string;
  class: SeatClass;
  layout: CoachLayout;
  seats: ScheduleSeat[];
}

export interface ScheduleSeats {
  scheduleId: string;
  fromIdx: number;
  toIdx: number;
  asOf: string;
  holdTtlSeconds: number;
  coaches: ScheduleSeatsCoach[];
  availability: Partial<Record<SeatClass, number>>;
}

export interface ScheduleSeatsParams {
  fromIdx: number;
  toIdx: number;
  class?: SeatClass;
}

// ---------------------------------------------------------------------------
// Admin schedules
// ---------------------------------------------------------------------------

export type ScheduleStatus = "scheduled" | "cancelled" | "completed";

export interface AdminSchedule {
  id: string;
  train: { id: string; number: string; name: string; operator: string };
  route: { id: string; name: string };
  date: string;
  departureTime: string;
  arrivalTime: string;
  durationMin: number;
  status: ScheduleStatus;
  fareByClass: FareByClass;
  currency: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  seatsExpected?: number;
  seatsPresent?: number;
  inventorySeeded?: number;
  inventorySeats?: number;
}

export interface AdminScheduleListQuery {
  page?: number;
  limit?: number;
  q?: string;
  status?: ScheduleStatus;
  date?: string;
  trainId?: string;
  routeId?: string;
}

export interface CreateScheduleInput {
  trainId: string;
  routeId: string;
  date: string;
  departureTime: string;
  fareByClass: FareByClass;
}

export interface UpdateScheduleInput {
  departureTime?: string;
  arrivalTime?: string;
  fareByClass?: FareByClass;
  status?: ScheduleStatus;
}

export interface SchedulePublishResult {
  scheduleId: string;
  status: string;
  seatsExpected: number;
  seatsPresent: number;
  created: number;
}

export interface ScheduleCancelResult {
  jobId: string;
  scheduleId: string;
  status: "cancelling";
  confirmedBookings: number;
  heldBookings: number;
  refundsQueued: number;
}
