import { apiRequest } from "@/services/api-client";
import type {
  AdminListQuery,
  AdminStation,
  Coach,
  CoachListQuery,
  CreateCoachInput,
  CreateCoachResult,
  CreateRouteInput,
  CreateStationInput,
  CreateTrainInput,
  PageResult,
  Route,
  Seat,
  SeatListQuery,
  Train,
  UpdateCoachInput,
  UpdateRouteInput,
  UpdateStationInput,
  UpdateTrainInput,
} from "@/types/catalog";

function buildQuery(
  params: Record<string, string | number | boolean | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

async function listResource<T>(
  path: string,
  query: Record<string, string | number | boolean | undefined>,
  signal?: AbortSignal,
): Promise<PageResult<T>> {
  const result = await apiRequest<T[]>(`${path}${buildQuery(query)}`, {
    signal,
  });
  return { items: result.data, meta: result.meta };
}

// ---------------------------------------------------------------------------
// Stations
// ---------------------------------------------------------------------------

export function listAdminStations(
  query: AdminListQuery = {},
  signal?: AbortSignal,
): Promise<PageResult<AdminStation>> {
  return listResource<AdminStation>(
    "/admin/stations",
    {
      page: query.page,
      limit: query.limit,
      q: query.q,
      active: query.active,
    },
    signal,
  );
}

/**
 * Fetches every station (including retired ones) for the route editor's
 * station picker, walking pagination until the last page.
 */
export async function listAllAdminStations(
  signal?: AbortSignal,
): Promise<AdminStation[]> {
  const collected: AdminStation[] = [];
  let page = 1;
  // Safety cap: 20 pages × 100 = 2,000 stations, far beyond any real catalog.
  for (let guard = 0; guard < 20; guard += 1) {
    const result = await listAdminStations({ page, limit: 100 }, signal);
    collected.push(...result.items);
    if (!result.meta.hasNext) break;
    page += 1;
  }
  return collected;
}

export async function getAdminStation(
  id: string,
  signal?: AbortSignal,
): Promise<AdminStation> {
  const result = await apiRequest<AdminStation>(
    `/admin/stations/${encodeURIComponent(id)}`,
    { signal },
  );
  return result.data;
}

export async function createStation(
  input: CreateStationInput,
): Promise<AdminStation> {
  const result = await apiRequest<AdminStation>("/admin/stations", {
    method: "POST",
    body: input,
  });
  return result.data;
}

export async function updateStation(
  id: string,
  input: UpdateStationInput,
  ifMatch?: number,
): Promise<AdminStation> {
  const result = await apiRequest<AdminStation>(
    `/admin/stations/${encodeURIComponent(id)}`,
    { method: "PATCH", body: input, ifMatch },
  );
  return result.data;
}

export async function deleteStation(id: string): Promise<void> {
  await apiRequest<void>(`/admin/stations/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Trains
// ---------------------------------------------------------------------------

export function listAdminTrains(
  query: AdminListQuery = {},
  signal?: AbortSignal,
): Promise<PageResult<Train>> {
  return listResource<Train>(
    "/admin/trains",
    {
      page: query.page,
      limit: query.limit,
      q: query.q,
      active: query.active,
    },
    signal,
  );
}

export async function getAdminTrain(
  id: string,
  signal?: AbortSignal,
): Promise<Train> {
  const result = await apiRequest<Train>(
    `/admin/trains/${encodeURIComponent(id)}`,
    { signal },
  );
  return result.data;
}

export async function createTrain(input: CreateTrainInput): Promise<Train> {
  const result = await apiRequest<Train>("/admin/trains", {
    method: "POST",
    body: input,
  });
  return result.data;
}

export async function updateTrain(
  id: string,
  input: UpdateTrainInput,
  ifMatch?: number,
): Promise<Train> {
  const result = await apiRequest<Train>(
    `/admin/trains/${encodeURIComponent(id)}`,
    { method: "PATCH", body: input, ifMatch },
  );
  return result.data;
}

export async function deleteTrain(id: string): Promise<void> {
  await apiRequest<void>(`/admin/trains/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Coaches and seats
// ---------------------------------------------------------------------------

export function listTrainCoaches(
  trainId: string,
  query: CoachListQuery = {},
  signal?: AbortSignal,
): Promise<PageResult<Coach>> {
  return listResource<Coach>(
    `/admin/trains/${encodeURIComponent(trainId)}/coaches`,
    {
      page: query.page,
      limit: query.limit,
      active: query.active,
    },
    signal,
  );
}

export async function getAdminCoach(
  id: string,
  signal?: AbortSignal,
): Promise<Coach> {
  const result = await apiRequest<Coach>(
    `/admin/coaches/${encodeURIComponent(id)}`,
    { signal },
  );
  return result.data;
}

export async function createCoach(
  trainId: string,
  input: CreateCoachInput,
): Promise<CreateCoachResult> {
  const result = await apiRequest<CreateCoachResult>(
    `/admin/trains/${encodeURIComponent(trainId)}/coaches`,
    { method: "POST", body: input },
  );
  return result.data;
}

export async function updateCoach(
  id: string,
  input: UpdateCoachInput,
  ifMatch?: number,
): Promise<Coach> {
  const result = await apiRequest<Coach>(
    `/admin/coaches/${encodeURIComponent(id)}`,
    { method: "PATCH", body: input, ifMatch },
  );
  return result.data;
}

export async function deleteCoach(id: string): Promise<void> {
  await apiRequest<void>(`/admin/coaches/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function listCoachSeats(
  coachId: string,
  query: SeatListQuery = {},
  signal?: AbortSignal,
): Promise<PageResult<Seat>> {
  return listResource<Seat>(
    `/admin/coaches/${encodeURIComponent(coachId)}/seats`,
    {
      page: query.page,
      limit: query.limit,
      active: query.active,
    },
    signal,
  );
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export function listAdminRoutes(
  query: AdminListQuery = {},
  signal?: AbortSignal,
): Promise<PageResult<Route>> {
  return listResource<Route>(
    "/admin/routes",
    {
      page: query.page,
      limit: query.limit,
      q: query.q,
      active: query.active,
    },
    signal,
  );
}

export async function getAdminRoute(
  id: string,
  signal?: AbortSignal,
): Promise<Route> {
  const result = await apiRequest<Route>(
    `/admin/routes/${encodeURIComponent(id)}`,
    { signal },
  );
  return result.data;
}

export async function createRoute(input: CreateRouteInput): Promise<Route> {
  const result = await apiRequest<Route>("/admin/routes", {
    method: "POST",
    body: input,
  });
  return result.data;
}

export async function updateRoute(
  id: string,
  input: UpdateRouteInput,
  ifMatch?: number,
): Promise<Route> {
  const result = await apiRequest<Route>(
    `/admin/routes/${encodeURIComponent(id)}`,
    { method: "PATCH", body: input, ifMatch },
  );
  return result.data;
}

export async function deleteRoute(id: string): Promise<void> {
  await apiRequest<void>(`/admin/routes/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
