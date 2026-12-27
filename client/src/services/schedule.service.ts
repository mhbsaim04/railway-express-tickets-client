import { apiRequest } from "@/services/api-client";
import type { PageResult } from "@/types/catalog";
import type {
  AdminSchedule,
  AdminScheduleListQuery,
  CreateScheduleInput,
  ScheduleCancelResult,
  ScheduleDetail,
  SchedulePublishResult,
  ScheduleSearchItem,
  ScheduleSearchParams,
  ScheduleSeats,
  ScheduleSeatsParams,
  UpdateScheduleInput,
} from "@/types/schedule";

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

// ---------------------------------------------------------------------------
// Public search / detail / seat availability
// ---------------------------------------------------------------------------

export async function searchSchedules(
  params: ScheduleSearchParams,
  signal?: AbortSignal,
): Promise<PageResult<ScheduleSearchItem>> {
  const result = await apiRequest<ScheduleSearchItem[]>(
    `/schedules${buildQuery({
      origin: params.origin,
      destination: params.destination,
      date: params.date,
      class: params.class,
      passengers: params.passengers,
      sort: params.sort,
      page: params.page,
      limit: params.limit,
    })}`,
    { auth: false, signal },
  );
  return { items: result.data, meta: result.meta };
}

export async function getSchedule(
  id: string,
  signal?: AbortSignal,
): Promise<ScheduleDetail> {
  const result = await apiRequest<ScheduleDetail>(
    `/schedules/${encodeURIComponent(id)}`,
    { auth: false, signal },
  );
  return result.data;
}

export async function getScheduleSeats(
  id: string,
  params: ScheduleSeatsParams,
  signal?: AbortSignal,
): Promise<ScheduleSeats> {
  const result = await apiRequest<ScheduleSeats>(
    `/schedules/${encodeURIComponent(id)}/seats${buildQuery({
      fromIdx: params.fromIdx,
      toIdx: params.toIdx,
      class: params.class,
    })}`,
    { auth: false, signal },
  );
  return result.data;
}

// ---------------------------------------------------------------------------
// Admin schedules
// ---------------------------------------------------------------------------

export async function listAdminSchedules(
  query: AdminScheduleListQuery = {},
  signal?: AbortSignal,
): Promise<PageResult<AdminSchedule>> {
  const result = await apiRequest<AdminSchedule[]>(
    `/admin/schedules${buildQuery({
      page: query.page,
      limit: query.limit,
      q: query.q,
      status: query.status,
      date: query.date,
      trainId: query.trainId,
      routeId: query.routeId,
    })}`,
    { signal },
  );
  return { items: result.data, meta: result.meta };
}

export async function getAdminSchedule(
  id: string,
  signal?: AbortSignal,
): Promise<AdminSchedule> {
  const result = await apiRequest<AdminSchedule>(
    `/admin/schedules/${encodeURIComponent(id)}`,
    { signal },
  );
  return result.data;
}

export async function createSchedule(
  input: CreateScheduleInput,
): Promise<AdminSchedule> {
  const result = await apiRequest<AdminSchedule>("/admin/schedules", {
    method: "POST",
    body: input,
  });
  return result.data;
}

export async function updateSchedule(
  id: string,
  input: UpdateScheduleInput,
  ifMatch?: number,
): Promise<AdminSchedule> {
  const result = await apiRequest<AdminSchedule>(
    `/admin/schedules/${encodeURIComponent(id)}`,
    { method: "PATCH", body: input, ifMatch },
  );
  return result.data;
}

export async function publishSchedule(id: string): Promise<SchedulePublishResult> {
  const result = await apiRequest<SchedulePublishResult>(
    `/admin/schedules/${encodeURIComponent(id)}/publish`,
    { method: "POST" },
  );
  return result.data;
}

export async function repairSchedule(id: string): Promise<SchedulePublishResult> {
  const result = await apiRequest<SchedulePublishResult>(
    `/admin/schedules/${encodeURIComponent(id)}/repair-inventory`,
    { method: "POST" },
  );
  return result.data;
}

export async function cancelSchedule(
  id: string,
  reason: string,
): Promise<ScheduleCancelResult> {
  const result = await apiRequest<ScheduleCancelResult>(
    `/admin/schedules/${encodeURIComponent(id)}/cancel`,
    { method: "POST", body: { reason } },
  );
  return result.data;
}
