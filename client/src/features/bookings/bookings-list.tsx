"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Ticket,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api-client";
import { useAuthSession } from "@/services/auth.service";
import { listBookings } from "@/services/booking.service";
import type {
  BookingStatus,
  BookingSummary,
  PaymentSummaryStatus,
} from "@/types/booking";
import type { ApiMeta } from "@/types/api";
import { cn } from "@/lib/utils";
import {
  formatFare,
  formatServiceDate,
  formatTimeDhaka,
} from "@/features/search/format";

const PAGE_SIZE = 10;

const STATUS_STYLES: Record<BookingStatus, string> = {
  held: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  confirmed: "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  cancelled: "bg-muted text-muted-foreground",
  expired: "bg-destructive/10 text-destructive",
};

const selectClassName =
  "h-10 w-full appearance-none rounded-xl border border-border bg-background pr-9 pl-3.5 text-sm font-medium text-foreground shadow-sm transition hover:border-ring/50 focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; items: BookingSummary[]; meta: ApiMeta }
  | { status: "error"; error: ApiError };

export function BookingsList() {
  const router = useRouter();
  const { data: session, isPending } = useAuthSession();
  const user = session?.user ?? null;

  const [statusFilter, setStatusFilter] = useState<BookingStatus | "">("");
  const [paymentFilter, setPaymentFilter] = useState<PaymentSummaryStatus | "">("");
  const [upcomingOnly, setUpcomingOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!isPending && !user) {
      router.replace("/login?next=%2Fbookings");
    }
  }, [isPending, router, user]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, paymentFilter, upcomingOnly]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    setState({ status: "loading" });
    listBookings(
      {
        status: statusFilter || undefined,
        paymentStatus: paymentFilter || undefined,
        upcoming: upcomingOnly || undefined,
        page,
        limit: PAGE_SIZE,
      },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setState({ status: "ready", items: result.items, meta: result.meta });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          error:
            error instanceof ApiError
              ? error
              : new ApiError(0, {}, "Could not load your bookings."),
        });
      });
    return () => controller.abort();
  }, [user, statusFilter, paymentFilter, upcomingOnly, page, reloadKey]);

  if (isPending || !user) {
    return (
      <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12" aria-busy="true">
        <p role="status" className="sr-only">Checking your session…</p>
        <div aria-hidden className="animate-pulse space-y-4 motion-reduce:animate-none">
          <div className="h-10 w-64 rounded bg-muted" />
          <div className="h-36 rounded-3xl bg-muted" />
          <div className="h-36 rounded-3xl bg-muted" />
        </div>
      </main>
    );
  }

  const filtersActive = Boolean(statusFilter || paymentFilter || upcomingOnly);
  const totalPages = state.status === "ready" ? (state.meta.totalPages ?? 0) : 0;

  return (
    <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <p className="text-sm font-semibold tracking-wide text-primary uppercase">My bookings</p>
      <h1 className="mt-2 font-heading text-4xl leading-[1.05] tracking-tight text-foreground sm:text-5xl">
        Your journeys
      </h1>
      <p className="mt-3 text-base text-muted-foreground" aria-live="polite">
        {state.status === "ready"
          ? `${state.meta.total ?? 0} ${(state.meta.total ?? 0) === 1 ? "booking" : "bookings"}`
          : "Your bookings, newest first."}
      </p>

      <div className="mt-6 flex flex-col gap-3 rounded-3xl bg-card p-4 shadow-sm ring-1 ring-black/5 sm:flex-row sm:flex-wrap sm:items-end sm:p-5">
        <div className="sm:w-48">
          <label htmlFor="bookings-status" className="mb-1.5 block text-sm font-medium text-foreground">Status</label>
          <select id="bookings-status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as BookingStatus | "")} className={selectClassName}>
            <option value="">All statuses</option>
            <option value="held">Held</option>
            <option value="confirmed">Confirmed</option>
            <option value="cancelled">Cancelled</option>
            <option value="expired">Expired</option>
          </select>
        </div>
        <div className="sm:w-52">
          <label htmlFor="bookings-payment" className="mb-1.5 block text-sm font-medium text-foreground">Payment</label>
          <select id="bookings-payment" value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value as PaymentSummaryStatus | "")} className={selectClassName}>
            <option value="">All payments</option>
            <option value="pending">Pending</option>
            <option value="paid">Paid</option>
            <option value="refund_pending">Refund pending</option>
            <option value="refunded">Refunded</option>
            <option value="partially_refunded">Partially refunded</option>
          </select>
        </div>
        <label className="flex h-10 cursor-pointer items-center gap-2.5 text-sm font-medium text-foreground">
          <input
            type="checkbox"
            checked={upcomingOnly}
            onChange={(event) => setUpcomingOnly(event.target.checked)}
            className="size-4 rounded border-border accent-primary"
          />
          Upcoming journeys only
        </label>
      </div>

      <section aria-label="Your bookings" className="mt-6" aria-busy={state.status === "loading"}>
        {state.status === "loading" ? (
          <div className="space-y-4" aria-hidden>
            {[0, 1, 2].map((index) => (
              <div key={index} className="animate-pulse rounded-3xl border border-border bg-card p-6 motion-reduce:animate-none">
                <div className="h-5 w-48 rounded bg-muted" />
                <div className="mt-4 h-4 w-72 max-w-full rounded bg-muted" />
              </div>
            ))}
            <span className="sr-only">Loading bookings…</span>
          </div>
        ) : state.status === "error" ? (
          <div role="alert" className="rounded-3xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
            <h2 className="font-heading text-2xl tracking-tight text-foreground">Couldn&apos;t load your bookings</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              {state.error.message || "Check your connection and try again."}
            </p>
            <Button type="button" className="mt-5 h-10 rounded-xl font-semibold" onClick={() => setReloadKey((key) => key + 1)}>
              Try again
            </Button>
          </div>
        ) : state.items.length === 0 ? (
          <div className="rounded-3xl border border-border bg-card px-6 py-12 text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full bg-secondary text-primary">
              <Ticket aria-hidden className="size-5" />
            </span>
            <h2 className="mt-4 font-heading text-2xl tracking-tight text-foreground">
              {filtersActive ? "No bookings match those filters" : "No bookings yet"}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
              {filtersActive
                ? "Try a different status or payment filter, or clear them to see everything."
                : "Search for a train, pick your seats, and your hold will appear here until you pay."}
            </p>
            {filtersActive ? (
              <Button
                type="button"
                variant="outline"
                className="mt-5 h-10 rounded-xl"
                onClick={() => {
                  setStatusFilter("");
                  setPaymentFilter("");
                  setUpcomingOnly(false);
                }}
              >
                Clear filters
              </Button>
            ) : (
              <Link href="/" className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
                Search trains
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {state.items.map((booking) => (
              <Link
                key={booking.id}
                href={`/bookings/${booking.id}`}
                className="group block rounded-3xl border border-border bg-card p-5 shadow-sm transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:p-6"
                aria-label={`Booking ${booking.pnr}, ${booking.journey.trainNumber} ${booking.journey.trainName}, status ${booking.status}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-heading text-xl tracking-tight text-foreground">{booking.pnr}</span>
                      <span className="text-sm text-muted-foreground">
                        {booking.journey.trainNumber} · {booking.journey.trainName}
                      </span>
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays aria-hidden className="size-4" />
                        {formatServiceDate(booking.journey.date)}
                      </span>
                      <span aria-hidden>·</span>
                      <span>
                        {booking.journey.originCode} {formatTimeDhaka(booking.journey.departureTime)} →{" "}
                        {booking.journey.destinationCode} {formatTimeDhaka(booking.journey.arrivalTime)}
                      </span>
                    </p>
                  </div>
                  <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize", STATUS_STYLES[booking.status])}>
                    {booking.status}
                  </span>
                </div>
                <p className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3 text-sm">
                  <span className="text-muted-foreground">
                    {booking.journey.class} · Payment {booking.paymentStatus.replaceAll("_", " ")}
                    {booking.status === "held" && booking.holdSecondsRemaining !== null
                      ? ` · hold left ${Math.max(0, Math.floor(booking.holdSecondsRemaining / 60))} min`
                      : ""}
                  </span>
                  <span className="font-bold tabular-nums">{formatFare(booking.totalFare)}</span>
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>

      {state.status === "ready" && totalPages > 1 ? (
        <nav aria-label="Bookings pages" className="mt-8 flex items-center justify-between gap-3">
          <Button type="button" variant="outline" className="h-10 rounded-xl" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
            <ChevronLeft aria-hidden />
            Previous
          </Button>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Page {page} of {totalPages}
          </p>
          <Button type="button" variant="outline" className="h-10 rounded-xl" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>
            Next
            <ChevronRight aria-hidden />
          </Button>
        </nav>
      ) : null}
    </main>
  );
}
