import { apiRequest } from "@/services/api-client";
import type { ApiMeta } from "@/types/api";
import type {
  Booking,
  BookingDetail,
  BookingSummary,
  CancelBookingInput,
  CancelBookingResult,
  CreateBookingInput,
  ListBookingsQuery,
  ReleaseHoldResult,
} from "@/types/booking";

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

export interface CreateBookingOutcome {
  booking: Booking;
  replay: boolean;
}

/**
 * Creates a held booking. The Idempotency-Key is minted once per checkout
 * attempt by the caller and reused across retries of the same submission,
 * so a double click can never create two holds.
 */
export async function createBooking(
  input: CreateBookingInput,
  idempotencyKey: string,
): Promise<CreateBookingOutcome> {
  const result = await apiRequest<Booking>("/bookings", {
    method: "POST",
    body: input,
    headers: { "Idempotency-Key": idempotencyKey },
  });
  return { booking: result.data, replay: result.meta.idempotentReplay === true };
}

export async function listBookings(
  query: ListBookingsQuery = {},
  signal?: AbortSignal,
): Promise<{ items: BookingSummary[]; meta: ApiMeta }> {
  const result = await apiRequest<BookingSummary[]>(
    `/bookings${buildQuery({
      status: query.status,
      paymentStatus: query.paymentStatus,
      upcoming: query.upcoming,
      page: query.page,
      limit: query.limit,
    })}`,
    { signal },
  );
  return { items: result.data, meta: result.meta };
}

export async function getBooking(
  id: string,
  signal?: AbortSignal,
): Promise<BookingDetail> {
  const result = await apiRequest<BookingDetail>(
    `/bookings/${encodeURIComponent(id)}`,
    { signal },
  );
  return result.data;
}

export async function releaseHold(id: string): Promise<ReleaseHoldResult> {
  const result = await apiRequest<ReleaseHoldResult>(
    `/bookings/${encodeURIComponent(id)}/hold`,
    { method: "DELETE" },
  );
  return result.data;
}

export async function cancelBooking(
  id: string,
  input: CancelBookingInput = {},
): Promise<CancelBookingResult> {
  const result = await apiRequest<CancelBookingResult>(
    `/bookings/${encodeURIComponent(id)}/cancel`,
    { method: "POST", body: input },
  );
  return result.data;
}

// ---------------------------------------------------------------------------
// Admin booking queries (ADM-005)
// ---------------------------------------------------------------------------

export interface AdminBookingSummary extends BookingSummary {
  userId: string;
  contact: { name: string; email: string; phone: string };
  passengerCount: number;
  seatNumbers: string[];
}

export interface AdminBookingEvent {
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  actorType: string;
  actorUserId: string | null;
  reason: string | null;
  createdAt: string;
}

export interface AdminBookingDetail extends BookingDetail {
  events: AdminBookingEvent[];
}

export interface AdminListBookingsQuery {
  pnr?: string;
  status?: BookingSummary["status"];
  paymentStatus?: BookingSummary["paymentStatus"];
  scheduleId?: string;
  userId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export async function listAdminBookings(
  query: AdminListBookingsQuery = {},
  signal?: AbortSignal,
): Promise<{ items: AdminBookingSummary[]; meta: ApiMeta }> {
  const result = await apiRequest<AdminBookingSummary[]>(
    `/admin/bookings${buildQuery({
      pnr: query.pnr,
      status: query.status,
      paymentStatus: query.paymentStatus,
      scheduleId: query.scheduleId,
      userId: query.userId,
      from: query.from,
      to: query.to,
      page: query.page,
      limit: query.limit,
    })}`,
    { signal },
  );
  return { items: result.data, meta: result.meta };
}

export async function getAdminBooking(
  id: string,
  signal?: AbortSignal,
): Promise<AdminBookingDetail> {
  const result = await apiRequest<AdminBookingDetail>(
    `/admin/bookings/${encodeURIComponent(id)}`,
    { signal },
  );
  return result.data;
}
