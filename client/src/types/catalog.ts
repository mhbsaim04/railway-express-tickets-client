import type { ApiMeta } from "@/types/api";

export type UserRole = "passenger" | "admin" | "operator";

export interface MeProfile {
  id: string;
  name: string | null;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  createdAt: string;
}

export interface PublicStation {
  id: string;
  code: string;
  name: string;
  city: string;
  active: boolean;
}

export interface AdminStation extends PublicStation {
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface StationSummary {
  id: string;
  code: string;
  name: string;
  city: string;
  active: boolean;
}

export interface Train {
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

export const SEAT_CLASSES = [
  "general",
  "sleeper",
  "ac",
  "business",
] as const;

export type SeatClass = (typeof SEAT_CLASSES)[number];

export const SEAT_CLASS_LABELS: Record<SeatClass, string> = {
  general: "General",
  sleeper: "Sleeper",
  ac: "AC",
  business: "Business",
};

export const SEAT_CLASS_DESCRIPTIONS: Record<SeatClass, string> = {
  general: "Standard non-air-conditioned seating",
  sleeper: "Berth-style overnight accommodation",
  ac: "Air-conditioned chair or berth",
  business: "Premium air-conditioned cabin",
};

export interface CoachLayout {
  rows: number;
  columns: number;
  aisleAfter: number;
}

export interface Coach {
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

export interface SeatPosition {
  row: number;
  column: number;
}

export interface Seat {
  id: string;
  trainId: string;
  coachId: string;
  seatNumber: string;
  class: SeatClass;
  position: SeatPosition;
  active: boolean;
}

export interface RouteStop {
  stationId: string;
  sequence: number;
  distanceKm: string;
  arrivalOffsetMin: number;
  departureOffsetMin: number;
  station: StationSummary | null;
}

export interface RoutePair {
  fromStationId: string;
  toStationId: string;
  fromIdx: number;
  toIdx: number;
  distanceKm: string;
}

export interface Route {
  id: string;
  name: string;
  stops: RouteStop[];
  pairs: RoutePair[];
  totalDistanceKm: string;
  active: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminListQuery {
  page?: number;
  limit?: number;
  q?: string;
  active?: boolean;
}

export interface CoachListQuery {
  page?: number;
  limit?: number;
  active?: boolean;
}

export interface SeatListQuery {
  page?: number;
  limit?: number;
  active?: boolean;
}

export interface CreateStationInput {
  code: string;
  name: string;
  city: string;
  active?: boolean;
}

export interface UpdateStationInput {
  name?: string;
  city?: string;
  active?: boolean;
}

export interface CreateTrainInput {
  number: string;
  name: string;
  operator: string;
}

export interface UpdateTrainInput {
  name?: string;
  operator?: string;
  active?: boolean;
}

export interface CreateCoachInput {
  code: string;
  class: SeatClass;
  seatCount: number;
  layout: CoachLayout;
}

export interface UpdateCoachInput {
  active?: boolean;
  layout?: CoachLayout;
  class?: SeatClass;
  seatCount?: number;
}

export interface RouteStopInput {
  stationId: string;
  sequence: number;
  distanceKm: string;
  arrivalOffsetMin: number;
  departureOffsetMin: number;
}

export interface CreateRouteInput {
  name: string;
  stops: RouteStopInput[];
  active?: boolean;
}

export interface UpdateRouteInput {
  name?: string;
  active?: boolean;
  stops?: RouteStopInput[];
}

export interface CreateCoachResult {
  coach: Coach;
  seats: Seat[];
}

export interface PageResult<T> {
  items: T[];
  meta: ApiMeta;
}
