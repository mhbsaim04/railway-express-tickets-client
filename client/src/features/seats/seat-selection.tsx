"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  Clock3,
  RefreshCw,
  TrainFront,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api-client";
import { getSchedule, getScheduleSeats } from "@/services/schedule.service";
import { SEAT_CLASS_LABELS, SEAT_CLASSES, type SeatClass } from "@/types/catalog";
import type {
  ScheduleDetail,
  ScheduleSeats,
  ScheduleSeatsCoach,
} from "@/types/schedule";
import { cn } from "@/lib/utils";
import {
  formatDuration,
  formatFare,
  formatServiceDate,
  formatTimeDhaka,
  subtractDecimalKm,
} from "@/features/search/format";

export interface SeatSelectionSearch {
  origin: string;
  destination: string;
  date: string;
  class: string;
  passengers: string;
  fromIdx: string;
  toIdx: string;
}

const selectClassName =
  "h-11 w-full appearance-none rounded-xl border border-border bg-background pr-9 pl-3.5 text-[0.95rem] font-medium text-foreground shadow-sm transition hover:border-ring/50 focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none";

function addOffsetMinutes(iso: string, offsetMin: number): string {
  return new Date(new Date(iso).getTime() + offsetMin * 60_000).toISOString();
}

type DetailState =
  | { status: "loading" }
  | { status: "ready"; detail: ScheduleDetail }
  | { status: "error"; error: ApiError };

type SeatsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; seats: ScheduleSeats }
  | { status: "error"; error: ApiError };

export function SeatSelection({
  scheduleId,
  search,
}: {
  scheduleId: string;
  search: SeatSelectionSearch;
}) {
  const classParam = SEAT_CLASSES.includes(search.class as SeatClass)
    ? (search.class as SeatClass)
    : undefined;

  const [detailState, setDetailState] = useState<DetailState>({ status: "loading" });
  const [detailReload, setDetailReload] = useState(0);
  const [seatsState, setSeatsState] = useState<SeatsState>({ status: "idle" });
  const [seatsReload, setSeatsReload] = useState(0);

  const [fromIdx, setFromIdx] = useState(0);
  const [toIdx, setToIdx] = useState(0);
  const [segmentTouched, setSegmentTouched] = useState(false);
  const [activeCoachId, setActiveCoachId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const summaryRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setDetailState({ status: "loading" });
    getSchedule(scheduleId, controller.signal)
      .then((detail) => {
        if (controller.signal.aborted) return;
        setDetailState({ status: "ready", detail });
        if (!segmentTouched) {
          const stops = detail.route.stops;
          let initialFrom = 0;
          let initialTo = stops.length - 1;
          const fromParsed = Number(search.fromIdx);
          const toParsed = Number(search.toIdx);
          if (
            Number.isInteger(fromParsed) &&
            Number.isInteger(toParsed) &&
            fromParsed >= 0 &&
            toParsed > fromParsed &&
            toParsed < stops.length
          ) {
            initialFrom = fromParsed;
            initialTo = toParsed;
          } else {
            const originStop = stops.find(
              (stop) => stop.station?.code === search.origin.toUpperCase(),
            );
            const destinationStop = stops.find(
              (stop) => stop.station?.code === search.destination.toUpperCase(),
            );
            if (originStop && destinationStop && originStop.idx < destinationStop.idx) {
              initialFrom = originStop.idx;
              initialTo = destinationStop.idx;
            }
          }
          setFromIdx(initialFrom);
          setToIdx(initialTo);
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDetailState({
          status: "error",
          error:
            error instanceof ApiError
              ? error
              : new ApiError(0, {}, "Could not load this journey."),
        });
      });
    return () => controller.abort();
    // Initial segment comes from the URL once; later edits are local.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleId, detailReload]);

  const detail = detailState.status === "ready" ? detailState.detail : null;
  const stops = useMemo(() => detail?.route.stops ?? [], [detail]);
  const segmentError =
    detail && (fromIdx >= toIdx || toIdx > stops.length - 1 || fromIdx < 0)
      ? "Choose an arrival stop after your departure stop."
      : null;
  const isBookable = detail?.status === "scheduled" && !segmentError;

  useEffect(() => {
    if (!detail || segmentError || detail.status !== "scheduled") {
      setSeatsState({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setSeatsState({ status: "loading" });
    getScheduleSeats(scheduleId, { fromIdx, toIdx }, controller.signal)
      .then((seats) => {
        if (controller.signal.aborted) return;
        setSeatsState({ status: "ready", seats });
        setActiveCoachId((current) => {
          if (current && seats.coaches.some((coach) => coach.id === current)) return current;
          const preferred = classParam
            ? seats.coaches.find((coach) => coach.class === classParam)
            : undefined;
          return preferred?.id ?? seats.coaches[0]?.id ?? null;
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setSeatsState({
          status: "error",
          error:
            error instanceof ApiError
              ? error
              : new ApiError(0, {}, "Could not load seat availability."),
        });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.id, fromIdx, toIdx, seatsReload, segmentError]);

  const seatsData = seatsState.status === "ready" ? seatsState.seats : null;

  const seatLookup = useMemo(() => {
    const map = new Map<string, { seat: ScheduleSeatsCoach["seats"][number]; coach: ScheduleSeatsCoach }>();
    for (const coach of seatsData?.coaches ?? []) {
      for (const seat of coach.seats) map.set(seat.id, { seat, coach });
    }
    return map;
  }, [seatsData]);

  const selectedEntries = selectedIds
    .map((id) => seatLookup.get(id))
    .filter((entry): entry is { seat: ScheduleSeatsCoach["seats"][number]; coach: ScheduleSeatsCoach } => Boolean(entry));
  const selectedClass = selectedEntries[0]?.coach.class;
  const selectedFare = selectedEntries[0]?.seat.fare;

  function toggleSeat(coach: ScheduleSeatsCoach, seatId: string, seatClass: SeatClass) {
    if (!isBookable) return;
    setSelectionError(null);
    setSelectedIds((current) => {
      if (current.includes(seatId)) {
        return current.filter((id) => id !== seatId);
      }
      if (current.length >= 6) {
        setSelectionError("You can select at most 6 seats in one booking.");
        return current;
      }
      const existingClass = current
        .map((id) => seatLookup.get(id)?.coach.class)
        .find(Boolean);
      if (existingClass && existingClass !== seatClass) {
        setSelectionError(
          `All seats must be the same class. You started with ${SEAT_CLASS_LABELS[existingClass]} — remove those seats first.`,
        );
        return current;
      }
      return [...current, seatId];
    });
    void coach;
  }

  function changeSegment(nextFrom: number, nextTo: number) {
    setSegmentTouched(true);
    setFromIdx(nextFrom);
    setToIdx(nextTo);
    setSelectedIds([]);
    setSelectionError(null);
  }

  const segment = useMemo(() => {
    if (!detail) return null;
    const fromStop = stops[fromIdx];
    const toStop = stops[toIdx];
    if (!fromStop || !toStop) return null;
    return {
      fromStop,
      toStop,
      departureTime: addOffsetMinutes(detail.departureTime, fromStop.departureOffsetMin),
      arrivalTime: addOffsetMinutes(detail.departureTime, toStop.arrivalOffsetMin),
      durationMin: toStop.arrivalOffsetMin - fromStop.departureOffsetMin,
      distanceKm: subtractDecimalKm(toStop.distanceKm, fromStop.distanceKm),
    };
  }, [detail, stops, fromIdx, toIdx]);

  const checkoutHref = (() => {
    if (!segment || selectedIds.length === 0) return null;
    const params = new URLSearchParams({
      scheduleId,
      seats: selectedIds.join(","),
      fromIdx: String(fromIdx),
      toIdx: String(toIdx),
    });
    if (segment.fromStop.station?.code) params.set("origin", segment.fromStop.station.code);
    if (segment.toStop.station?.code) params.set("destination", segment.toStop.station.code);
    if (search.date) params.set("date", search.date);
    return `/checkout?${params.toString()}`;
  })();

  const backHref = (() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(search)) {
      if (value && key !== "fromIdx" && key !== "toIdx") params.set(key, value);
    }
    const qs = params.toString();
    return qs ? `/search?${qs}` : "/search";
  })();

  if (detailState.status === "loading") {
    return (
      <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="animate-pulse motion-reduce:animate-none" aria-busy="true">
          <div className="h-4 w-40 rounded bg-muted" />
          <div className="mt-4 h-11 w-96 max-w-full rounded bg-muted" />
          <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="h-96 rounded-3xl border border-border bg-card p-6">
              <div className="h-5 w-56 rounded bg-muted" />
              <div className="mt-6 space-y-3">
                {[0, 1, 2, 3, 4].map((index) => (
                  <div key={index} className="h-9 w-full rounded bg-muted" />
                ))}
              </div>
            </div>
            <div className="h-64 rounded-3xl border border-border bg-card p-6">
              <div className="h-5 w-40 rounded bg-muted" />
              <div className="mt-6 h-10 w-full rounded bg-muted" />
            </div>
          </div>
          <span className="sr-only">Loading seats…</span>
        </div>
      </main>
    );
  }

  if (detailState.status === "error") {
    const notFound = detailState.error.status === 404;
    return (
      <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
          <ArrowLeft aria-hidden className="size-4" />
          Back to results
        </Link>
        <div role="alert" className="mt-6 rounded-3xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
          <h1 className="font-heading text-3xl tracking-tight text-foreground">
            {notFound ? "Journey not found" : "Couldn't load seats"}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            {notFound
              ? "This schedule doesn't exist or is no longer published."
              : detailState.error.message || "Check your connection and try again."}
          </p>
          {!notFound ? (
            <Button type="button" className="mt-5 h-10 rounded-xl font-semibold" onClick={() => setDetailReload((key) => key + 1)}>
              Try again
            </Button>
          ) : null}
        </div>
      </main>
    );
  }

  const journey = detailState.detail;
  const activeCoach = seatsData?.coaches.find((coach) => coach.id === activeCoachId) ?? seatsData?.coaches[0] ?? null;

  return (
    <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        Back to results
      </Link>

      <header className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-secondary text-primary">
            <TrainFront aria-hidden className="size-6" />
          </span>
          <div>
            <h1 className="font-heading text-3xl leading-tight tracking-tight text-foreground sm:text-4xl">
              Choose seats
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">
                {journey.train.number} · {journey.train.name}
              </span>
              <span aria-hidden>·</span>
              <span className="inline-flex items-center gap-1">
                <CalendarDays aria-hidden className="size-4" />
                {formatServiceDate(journey.date)}
              </span>
              <span aria-hidden>·</span>
              <span>{journey.route.name}</span>
            </p>
          </div>
        </div>
        <span
          className={cn(
            "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize",
            journey.status === "scheduled"
              ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400"
              : "bg-muted text-muted-foreground",
          )}
        >
          {journey.status}
        </span>
      </header>

      {journey.status !== "scheduled" ? (
        <p role="status" className="mt-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
          This schedule is {journey.status}, so seats can no longer be selected for it.
        </p>
      ) : null}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <section aria-label="Journey segment" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr]">
              <div>
                <label htmlFor="seats-from" className="text-sm font-medium text-foreground">Board at</label>
                <div className="relative mt-1.5">
                  <select id="seats-from" value={fromIdx} onChange={(event) => changeSegment(Number(event.target.value), toIdx)} className={selectClassName}>
                    {stops.map((stop) => (
                      <option key={stop.idx} value={stop.idx} disabled={stop.idx >= stops.length - 1}>
                        {stop.station?.code ?? "—"} — {stop.station?.name ?? "Unknown station"}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
                </div>
              </div>
              <div>
                <label htmlFor="seats-to" className="text-sm font-medium text-foreground">Alight at</label>
                <div className="relative mt-1.5">
                  <select id="seats-to" value={toIdx} onChange={(event) => changeSegment(fromIdx, Number(event.target.value))} className={selectClassName}>
                    {stops.map((stop) => (
                      <option key={stop.idx} value={stop.idx} disabled={stop.idx === 0}>
                        {stop.station?.code ?? "—"} — {stop.station?.name ?? "Unknown station"}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
                </div>
              </div>
            </div>
            {segmentError ? (
              <p role="alert" className="mt-3 text-sm font-medium text-destructive">{segmentError}</p>
            ) : segment ? (
              <p className="mt-4 text-sm text-muted-foreground" aria-live="polite">
                <span className="font-semibold text-foreground">{formatTimeDhaka(segment.departureTime)}</span>{" "}
                from {segment.fromStop.station?.name ?? "origin"} →{" "}
                <span className="font-semibold text-foreground">{formatTimeDhaka(segment.arrivalTime)}</span>{" "}
                at {segment.toStop.station?.name ?? "destination"} · {formatDuration(segment.durationMin)} · {segment.distanceKm} km
              </p>
            ) : null}
          </section>

          <section aria-label="Seat map" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-heading text-xl tracking-tight text-foreground">Seat map</h2>
              {journey.status === "scheduled" && !segmentError ? (
                <Button type="button" variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => setSeatsReload((key) => key + 1)} disabled={seatsState.status === "loading"}>
                  <RefreshCw aria-hidden className={cn(seatsState.status === "loading" && "animate-spin motion-reduce:animate-none")} />
                  Refresh availability
                </Button>
              ) : null}
            </div>

            {seatsState.status === "loading" || seatsState.status === "idle" ? (
              <div className="mt-5 space-y-3" role="status" aria-label="Loading seats" aria-busy={seatsState.status === "loading"}>
                {[0, 1, 2].map((index) => (
                  <div key={index} className="h-24 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />
                ))}
                {journey.status === "scheduled" && !segmentError ? null : (
                  <p className="text-sm text-muted-foreground">Seat selection is unavailable for this segment.</p>
                )}
              </div>
            ) : seatsState.status === "error" ? (
              <div role="alert" className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-4">
                <p className="text-sm text-foreground">
                  {seatsState.error.code === "INVENTORY_NOT_SEEDED"
                    ? "Seat inventory for this schedule is incomplete. An admin needs to repair it before seats can be booked."
                    : seatsState.error.code === "SCHEDULE_NOT_BOOKABLE"
                      ? "This schedule is no longer bookable."
                      : seatsState.error.message || "Could not load seat availability."}
                </p>
                <Button type="button" variant="outline" size="sm" className="mt-3 h-9 rounded-lg" onClick={() => setSeatsReload((key) => key + 1)}>
                  Try again
                </Button>
              </div>
            ) : seatsData ? (
              <>
                <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Coaches">
                  {seatsData.coaches.map((coach) => {
                    const available = coach.seats.filter((seat) => seat.status === "available").length;
                    const isActive = coach.id === (activeCoach?.id ?? coach.id);
                    return (
                      <button
                        key={coach.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-controls={`coach-panel-${coach.id}`}
                        id={`coach-tab-${coach.id}`}
                        onClick={() => setActiveCoachId(coach.id)}
                        className={cn(
                          "shrink-0 rounded-2xl border px-4 py-2.5 text-sm font-semibold whitespace-nowrap shadow-sm transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                          isActive
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background text-foreground hover:border-ring/50",
                        )}
                      >
                        Coach {coach.code} · {SEAT_CLASS_LABELS[coach.class]}
                        <span className={cn("ml-2 text-xs font-medium", isActive ? "text-primary-foreground/80" : "text-muted-foreground")}>
                          {available} free
                        </span>
                      </button>
                    );
                  })}
                </div>

                <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground" aria-label="Seat legend">
                  <li className="flex items-center gap-2">
                    <span aria-hidden className="inline-flex size-4 items-center justify-center rounded border border-emerald-600 bg-emerald-50 dark:bg-emerald-950">
                      <BadgeCheck aria-hidden className="size-3 text-emerald-700 dark:text-emerald-300" />
                    </span>
                    Available
                  </li>
                  <li className="flex items-center gap-2">
                    <span aria-hidden className="inline-flex size-4 items-center justify-center rounded border border-amber-500 bg-amber-100 dark:bg-amber-900">
                      <Clock3 aria-hidden className="size-3 text-amber-700 dark:text-amber-200" />
                    </span>
                    Held by another passenger
                  </li>
                  <li className="flex items-center gap-2">
                    <span aria-hidden className="inline-flex size-4 items-center justify-center rounded bg-foreground text-[9px] font-bold text-background">
                      <X aria-hidden className="size-3" />
                    </span>
                    Booked
                  </li>
                  <li className="flex items-center gap-2">
                    <span aria-hidden className="inline-block size-4 rounded bg-primary" />
                    Your selection
                  </li>
                </ul>

                {selectionError ? (
                  <p role="alert" className="mt-3 text-sm font-medium text-destructive">{selectionError}</p>
                ) : null}

                {activeCoach ? (
                  <div
                    key={activeCoach.id}
                    role="tabpanel"
                    id={`coach-panel-${activeCoach.id}`}
                    aria-labelledby={`coach-tab-${activeCoach.id}`}
                    className="mt-5"
                  >
                    <SeatGrid
                      coach={activeCoach}
                      isBookable={isBookable}
                      selectedIds={selectedIds}
                      onToggle={(seatId) => toggleSeat(activeCoach, seatId, activeCoach.class)}
                    />
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-muted-foreground">This train has no coaches with seats for this segment.</p>
                )}
              </>
            ) : null}
          </section>
        </div>

        <aside ref={summaryRef} className="space-y-6 lg:sticky lg:top-24" aria-label="Selection summary">
          <section className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="font-heading text-xl tracking-tight text-foreground">Your selection</h2>
            {selectedEntries.length === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                Tap available seats to select them. You can pick up to 6 seats, all in
                the same coach class. Nothing is held until you confirm passenger
                details at checkout.
              </p>
            ) : (
              <>
                <p className="mt-3 text-sm text-muted-foreground" aria-live="polite">
                  {selectedEntries.length} {selectedEntries.length === 1 ? "seat" : "seats"} ·{" "}
                  {selectedClass ? SEAT_CLASS_LABELS[selectedClass] : ""}
                </p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {selectedEntries.map(({ seat, coach }) => (
                    <li key={seat.id}>
                      <button
                        type="button"
                        onClick={() => toggleSeat(coach, seat.id, coach.class)}
                        aria-label={`Remove seat ${seat.number} in coach ${coach.code}`}
                        className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-sm font-semibold text-secondary-foreground transition hover:bg-secondary/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {coach.code} · {seat.number}
                        <X aria-hidden className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
                <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Subtotal</dt>
                    <dd className="font-semibold tabular-nums">{selectedFare ? formatFare(selectedFare, selectedEntries.length) : "—"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Tax</dt>
                    <dd className="tabular-nums">৳0.00</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Discount</dt>
                    <dd className="tabular-nums">−৳0.00</dd>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 text-base">
                    <dt className="font-semibold">Total</dt>
                    <dd className="font-bold tabular-nums">{selectedFare ? formatFare(selectedFare, selectedEntries.length) : "—"}</dd>
                  </div>
                </dl>
              </>
            )}

            {checkoutHref && isBookable ? (
              <Link
                href={checkoutHref}
                className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                Continue to passenger details
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            ) : (
              <Button type="button" disabled className="mt-5 h-11 w-full rounded-xl font-semibold">
                Continue to passenger details
              </Button>
            )}
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Fares are confirmed by the server at checkout. Your seats are held for
              10 minutes once the booking is created.
            </p>
          </section>

          {segment ? (
            <section className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6" aria-label="Segment summary">
              <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">Segment</h2>
              <p className="mt-3 text-sm leading-relaxed text-foreground">
                <span className="font-semibold">{segment.fromStop.station?.code}</span>{" "}
                {formatTimeDhaka(segment.departureTime)} →{" "}
                <span className="font-semibold">{segment.toStop.station?.code}</span>{" "}
                {formatTimeDhaka(segment.arrivalTime)}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {formatDuration(segment.durationMin)} · {segment.distanceKm} km
              </p>
            </section>
          ) : null}
        </aside>
      </div>
    </main>
  );
}

interface SeatGridProps {
  coach: ScheduleSeatsCoach;
  isBookable: boolean;
  selectedIds: string[];
  onToggle: (seatId: string) => void;
}

function SeatGrid({ coach, isBookable, selectedIds, onToggle }: SeatGridProps) {
  const selected = new Set(selectedIds);
  const rows = new Map<number, ScheduleSeatsCoach["seats"]>();
  for (const seat of coach.seats) {
    const rowSeats = rows.get(seat.position.row) ?? [];
    rowSeats.push(seat);
    rows.set(seat.position.row, rowSeats);
  }
  const sortedRows = [...rows.entries()].sort((a, b) => a[0] - b[0]);
  const availableCount = coach.seats.filter((seat) => seat.status === "available").length;

  return (
    <div className="rounded-2xl border border-border bg-background/60 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-foreground">
          Coach {coach.code}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {SEAT_CLASS_LABELS[coach.class]}
          </span>
        </h3>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {availableCount} of {coach.seats.length} available
        </p>
      </div>

      {sortedRows.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No seats in this coach.</p>
      ) : (
        <div className="mt-4 overflow-x-auto pb-1">
          <div className="flex min-w-max flex-col gap-1.5" role="group" aria-label={`Seats in coach ${coach.code}`}>
            {sortedRows.map(([rowNumber, rowSeats]) => (
              <div key={rowNumber} className="flex items-center gap-1.5">
                <span aria-hidden className="w-6 shrink-0 text-right text-xs font-medium text-muted-foreground tabular-nums">
                  {rowNumber}
                </span>
                {[...rowSeats]
                  .sort((a, b) => a.position.column - b.position.column)
                  .map((seat) => {
                    const isSelected = selected.has(seat.id);
                    const isAvailable = seat.status === "available" && isBookable;
                    return (
                      <span key={seat.id} className="contents">
                        {coach.layout.aisleAfter > 0 && seat.position.column === coach.layout.aisleAfter + 1 ? (
                          <span aria-hidden className="w-4 shrink-0" />
                        ) : null}
                        <button
                          type="button"
                          disabled={!isAvailable && !isSelected}
                          aria-pressed={isSelected}
                          aria-label={`Seat ${seat.number} in coach ${coach.code}, ${isSelected ? "selected" : seat.status}`}
                          onClick={() => onToggle(seat.id)}
                          className={cn(
                            "relative grid size-10 shrink-0 place-items-center rounded-lg border text-[11px] font-bold transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                            !isSelected && seat.status === "available" && "border-emerald-600/50 bg-emerald-50 text-emerald-900 hover:border-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-200",
                            !isSelected && seat.status === "held" && "cursor-not-allowed border-amber-500/60 bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
                            !isSelected && seat.status === "booked" && "cursor-not-allowed border-foreground bg-foreground text-background opacity-70",
                            isSelected && "border-primary bg-primary text-primary-foreground shadow-sm",
                          )}
                        >
                          <span className={cn(seat.status === "booked" && !isSelected && "line-through")}>
                            {seat.number}
                          </span>
                          {!isSelected && seat.status === "held" ? (
                            <Clock3 aria-hidden className="absolute -top-1 -right-1 size-3 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-200" />
                          ) : null}
                          {!isSelected && seat.status === "booked" ? (
                            <X aria-hidden className="absolute -top-1 -right-1 size-3 rounded-full bg-foreground text-background" />
                          ) : null}
                          {isSelected ? (
                            <BadgeCheck aria-hidden className="absolute -top-1 -right-1 size-3.5 rounded-full bg-primary text-primary-foreground" />
                          ) : null}
                        </button>
                      </span>
                    );
                  })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
