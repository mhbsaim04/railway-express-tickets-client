"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowLeftRight,
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  Clock3,
  Minus,
  Plus,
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
} from "@/types/schedule";
import { cn } from "@/lib/utils";
import {
  dayOffsetLabel,
  decimalToPaisa,
  formatDuration,
  formatFare,
  formatServiceDate,
  formatTimeDhaka,
} from "./format";

const selectClassName =
  "h-11 w-full appearance-none rounded-xl border border-border bg-background pr-9 pl-3.5 text-[0.95rem] font-medium text-foreground shadow-sm transition hover:border-ring/50 focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none";

function addOffsetMinutes(iso: string, offsetMin: number): string {
  return new Date(new Date(iso).getTime() + offsetMin * 60_000).toISOString();
}

function subtractDecimalKm(to: string, from: string): string {
  const diff = decimalToPaisa(to) - decimalToPaisa(from);
  const negative = diff < BigInt(0);
  const abs = negative ? -diff : diff;
  const whole = abs / BigInt(100);
  const fraction = (abs % BigInt(100)).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

type DetailState =
  | { status: "loading" }
  | { status: "ready"; detail: ScheduleDetail }
  | { status: "error"; error: ApiError };

type SeatsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; seats: ScheduleSeats }
  | { status: "unavailable"; message: string }
  | { status: "error"; error: ApiError };

export interface JourneySearchParams {
  origin: string;
  destination: string;
  date: string;
  class: string;
  passengers: string;
  fromIdx: string;
  toIdx: string;
}

export function JourneyDetail({
  scheduleId,
  search,
}: {
  scheduleId: string;
  search: JourneySearchParams;
}) {
  const originCode = search.origin.toUpperCase();
  const destinationCode = search.destination.toUpperCase();
  const classParam = SEAT_CLASSES.includes(search.class as SeatClass)
    ? (search.class as SeatClass)
    : undefined;
  const passengersParam = (() => {
    const parsed = Number(search.passengers);
    return Number.isInteger(parsed) && parsed >= 1 && parsed <= 6 ? parsed : 1;
  })();
  const fromIdxParam = Number(search.fromIdx);
  const toIdxParam = Number(search.toIdx);

  const backHref = (() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(search)) {
      if (value && key !== "fromIdx" && key !== "toIdx") params.set(key, value);
    }
    const qs = params.toString();
    return qs ? `/search?${qs}` : "/search";
  })();

  const [detailState, setDetailState] = useState<DetailState>({ status: "loading" });
  const [detailReload, setDetailReload] = useState(0);
  const [fromIdx, setFromIdx] = useState(0);
  const [toIdx, setToIdx] = useState(0);
  const [segmentTouched, setSegmentTouched] = useState(false);
  const [passengers, setPassengers] = useState(passengersParam);
  const [selectedClass, setSelectedClass] = useState<SeatClass | "all">(
    classParam ?? "all",
  );
  const [seatsState, setSeatsState] = useState<SeatsState>({ status: "idle" });
  const [seatsReload, setSeatsReload] = useState(0);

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
          if (
            Number.isInteger(fromIdxParam) &&
            Number.isInteger(toIdxParam) &&
            fromIdxParam >= 0 &&
            toIdxParam > fromIdxParam &&
            toIdxParam < stops.length
          ) {
            initialFrom = fromIdxParam;
            initialTo = toIdxParam;
          } else {
            const originStop = stops.find(
              (stop) => stop.station?.code === originCode,
            );
            const destinationStop = stops.find(
              (stop) => stop.station?.code === destinationCode,
            );
            if (
              originStop &&
              destinationStop &&
              originStop.idx < destinationStop.idx
            ) {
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
    // startPoint params are read once for the initial segment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleId, detailReload]);

  const detail = detailState.status === "ready" ? detailState.detail : null;
  const stops = useMemo(() => detail?.route.stops ?? [], [detail]);
  const segmentError =
    detail && (fromIdx >= toIdx || toIdx > stops.length - 1 || fromIdx < 0)
      ? "Choose an arrival stop after your departure stop."
      : null;
  const isBookable = detail?.status === "scheduled" && !segmentError;

  const loadSeats = useCallback(() => {
    if (!detail || segmentError || detail.status !== "scheduled") return;
    setSeatsReload((key) => key + 1);
  }, [detail, segmentError]);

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
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.code === "SCHEDULE_NOT_BOOKABLE") {
          setSeatsState({
            status: "unavailable",
            message: "This schedule is no longer bookable, so seat availability is closed.",
          });
          return;
        }
        setSeatsState({
          status: "error",
          error:
            error instanceof ApiError
              ? error
              : new ApiError(0, {}, "Could not load seat availability."),
        });
      });
    return () => controller.abort();
    // seatsReload is an explicit refresh trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.id, fromIdx, toIdx, seatsReload, segmentError]);

  const seats = seatsState.status === "ready" ? seatsState.seats : null;

  const segment = useMemo(() => {
    if (!detail) return null;
    const fromStop = stops[fromIdx];
    const toStop = stops[toIdx];
    if (!fromStop || !toStop) return null;
    const departureTime = addOffsetMinutes(
      detail.departureTime,
      fromStop.departureOffsetMin,
    );
    const arrivalTime = addOffsetMinutes(
      detail.departureTime,
      toStop.arrivalOffsetMin,
    );
    return {
      fromStop,
      toStop,
      departureTime,
      arrivalTime,
      durationMin: toStop.arrivalOffsetMin - fromStop.departureOffsetMin,
      distanceKm: subtractDecimalKm(toStop.distanceKm, fromStop.distanceKm),
    };
  }, [detail, stops, fromIdx, toIdx]);

  const classesPresent = useMemo(() => {
    if (!detail) return [] as SeatClass[];
    const present = new Set(detail.coaches.map((coach) => coach.class));
    return SEAT_CLASSES.filter((seatClass) => present.has(seatClass));
  }, [detail]);

  const visibleCoaches = useMemo(() => {
    if (!seats) return [];
    return selectedClass === "all"
      ? seats.coaches
      : seats.coaches.filter((coach) => coach.class === selectedClass);
  }, [seats, selectedClass]);

  if (detailState.status === "loading") {
    return (
      <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="animate-pulse motion-reduce:animate-none" aria-busy="true">
          <div className="h-4 w-40 rounded bg-muted" />
          <div className="mt-4 h-11 w-96 max-w-full rounded bg-muted" />
          <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px]">
            <div className="h-80 rounded-3xl border border-border bg-card p-6">
              <div className="h-5 w-56 rounded bg-muted" />
              <div className="mt-6 space-y-4">
                {[0, 1, 2, 3].map((index) => (
                  <div key={index} className="h-8 w-full rounded bg-muted" />
                ))}
              </div>
            </div>
            <div className="h-64 rounded-3xl border border-border bg-card p-6">
              <div className="h-5 w-40 rounded bg-muted" />
              <div className="mt-6 h-10 w-full rounded bg-muted" />
              <div className="mt-4 h-10 w-full rounded bg-muted" />
            </div>
          </div>
          <span className="sr-only">Loading journey…</span>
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
            {notFound ? "Journey not found" : "Couldn't load this journey"}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            {notFound
              ? "This schedule doesn't exist or is no longer published. It may have been retired."
              : detailState.error.message || "Check your connection and try again."}
          </p>
          {!notFound ? (
            <Button
              type="button"
              className="mt-5 h-10 rounded-xl font-semibold"
              onClick={() => setDetailReload((key) => key + 1)}
            >
              Try again
            </Button>
          ) : null}
        </div>
      </main>
    );
  }

  const journey = detailState.detail;
  const statusBadge =
    journey.status === "scheduled"
      ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400"
      : journey.status === "cancelled"
        ? "bg-destructive/10 text-destructive"
        : "bg-muted text-muted-foreground";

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
              {journey.train.number} · {journey.train.name}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <span>{journey.train.operator || "Bangladesh Railway"}</span>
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
            "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap capitalize",
            statusBadge,
          )}
        >
          {journey.status}
        </span>
      </header>

      {journey.status !== "scheduled" ? (
        <p role="status" className="mt-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
          This schedule is {journey.status}. You can still review its route and fares below,
          but seats can no longer be booked for it.
        </p>
      ) : null}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          {/* Segment picker */}
          <section aria-label="Journey segment" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="font-heading text-xl tracking-tight text-foreground">Your segment</h2>
            <div className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
              <div>
                <label htmlFor="segment-from" className="text-sm font-medium text-foreground">
                  Board at
                </label>
                <div className="relative mt-1.5">
                  <select
                    id="segment-from"
                    value={fromIdx}
                    onChange={(event) => {
                      setSegmentTouched(true);
                      setFromIdx(Number(event.target.value));
                    }}
                    className={selectClassName}
                  >
                    {stops.map((stop) => (
                      <option key={stop.idx} value={stop.idx} disabled={stop.idx >= stops.length - 1}>
                        {stop.station?.code ?? "—"} — {stop.station?.name ?? "Unknown station"}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
                </div>
              </div>
              <button
                type="button"
                aria-label="Swap boarding and alighting stops"
                onClick={() => {
                  setSegmentTouched(true);
                  const previousFrom = fromIdx;
                  setFromIdx(toIdx);
                  setToIdx(previousFrom);
                }}
                className="grid size-10 place-items-center justify-self-center rounded-full border border-border bg-card text-primary shadow-sm transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ArrowLeftRight aria-hidden className="size-4 rotate-90 sm:rotate-0" />
              </button>
              <div>
                <label htmlFor="segment-to" className="text-sm font-medium text-foreground">
                  Alight at
                </label>
                <div className="relative mt-1.5">
                  <select
                    id="segment-to"
                    value={toIdx}
                    onChange={(event) => {
                      setSegmentTouched(true);
                      setToIdx(Number(event.target.value));
                    }}
                    className={selectClassName}
                  >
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
              <p role="alert" className="mt-3 text-sm font-medium text-destructive">
                {segmentError}
              </p>
            ) : segment ? (
              <p className="mt-4 text-sm text-muted-foreground" aria-live="polite">
                <span className="font-semibold text-foreground">
                  {formatTimeDhaka(segment.departureTime)}
                </span>{" "}
                from {segment.fromStop.station?.name ?? "origin"} →{" "}
                <span className="font-semibold text-foreground">
                  {formatTimeDhaka(segment.arrivalTime)}
                </span>{" "}
                at {segment.toStop.station?.name ?? "destination"} ·{" "}
                {formatDuration(segment.durationMin)} · {segment.distanceKm} km
                {dayOffsetLabel(segment.departureTime, segment.arrivalTime) ? (
                  <> · arrives {dayOffsetLabel(segment.departureTime, segment.arrivalTime)} later</>
                ) : null}
              </p>
            ) : null}
          </section>

          {/* Stops timeline */}
          <section aria-label="Route stops" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="font-heading text-xl tracking-tight text-foreground">Route stops</h2>
            <ol className="mt-5 space-y-0">
              {stops.map((stop, index) => {
                const isFirst = index === 0;
                const isLast = index === stops.length - 1;
                const inSegment = stop.idx >= fromIdx && stop.idx <= toIdx;
                const isBoarding = stop.idx === fromIdx;
                const isAlighting = stop.idx === toIdx;
                const arrival = addOffsetMinutes(journey.departureTime, stop.arrivalOffsetMin);
                const departure = addOffsetMinutes(journey.departureTime, stop.departureOffsetMin);
                return (
                  <li key={stop.idx} className="relative flex gap-4">
                    <div aria-hidden className="flex flex-col items-center">
                      <span
                        className={cn(
                          "z-10 mt-1 size-3 shrink-0 rounded-full border-2",
                          inSegment
                            ? "border-primary bg-primary"
                            : "border-border bg-background",
                        )}
                      />
                      {!isLast ? <span className={cn("w-0.5 flex-1", inSegment && stop.idx < toIdx ? "bg-primary" : "bg-border")} /> : null}
                    </div>
                    <div className={cn("min-w-0 flex-1 pb-6", !inSegment && "opacity-60")}>
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-foreground">
                          {stop.station?.name ?? "Unknown station"}
                        </span>
                        <span className="text-sm text-muted-foreground">
                          {stop.station?.code}
                          {stop.station?.city ? ` · ${stop.station.city}` : ""}
                        </span>
                        {isBoarding && !isAlighting ? (
                          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground">
                            Boarding
                          </span>
                        ) : null}
                        {isAlighting && !isBoarding ? (
                          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground">
                            Alighting
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {isFirst ? (
                          <>Departs {formatTimeDhaka(departure)}</>
                        ) : isLast ? (
                          <>Arrives {formatTimeDhaka(arrival)}</>
                        ) : (
                          <>
                            Arr {formatTimeDhaka(arrival)} · Dep {formatTimeDhaka(departure)}
                          </>
                        )}
                        <span aria-hidden> · </span>
                        {stop.distanceKm} km from origin
                      </p>
                    </div>
                    <span className="pt-0.5 text-sm font-medium text-muted-foreground tabular-nums">
                      {isFirst ? formatTimeDhaka(departure) : isLast ? formatTimeDhaka(arrival) : ""}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>

          {/* Seat availability map */}
          <section id="seat-map" aria-label="Seat availability" className="scroll-mt-24 rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-heading text-xl tracking-tight text-foreground">Seat availability</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {segmentError
                    ? "Pick a valid segment above to see seats."
                    : journey.status !== "scheduled"
                      ? "Seats are closed for this schedule."
                      : "Live availability for the selected segment. Held seats free up after 10 minutes."}
                </p>
              </div>
              {isBookable ? (
                <Button type="button" variant="outline" size="sm" className="h-9 rounded-lg" onClick={loadSeats} disabled={seatsState.status === "loading"}>
                  <RefreshCw aria-hidden className={cn(seatsState.status === "loading" && "animate-spin motion-reduce:animate-none")} />
                  Refresh
                </Button>
              ) : null}
            </div>

            {seatsState.status === "ready" ? (
              <>
                <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filter coaches by class">
                  <button
                    type="button"
                    aria-pressed={selectedClass === "all"}
                    onClick={() => setSelectedClass("all")}
                    className={cn(
                      "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      selectedClass === "all"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:border-ring/50",
                    )}
                  >
                    All classes
                  </button>
                  {classesPresent.map((seatClass) => (
                    <button
                      key={seatClass}
                      type="button"
                      aria-pressed={selectedClass === seatClass}
                      onClick={() => setSelectedClass(seatClass)}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        selectedClass === seatClass
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-foreground hover:border-ring/50",
                      )}
                    >
                      {SEAT_CLASS_LABELS[seatClass]}
                    </button>
                  ))}
                </div>

                <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground" aria-label="Seat legend">
                  <li className="flex items-center gap-2">
                    <span aria-hidden className="inline-block size-4 rounded border border-emerald-600 bg-emerald-50 dark:bg-emerald-950" />
                    Available
                  </li>
                  <li className="flex items-center gap-2">
                    <span aria-hidden className="inline-block size-4 rounded border border-amber-500 bg-amber-100 dark:bg-amber-900" />
                    Held
                  </li>
                  <li className="flex items-center gap-2">
                    <span aria-hidden className="inline-flex size-4 items-center justify-center rounded bg-foreground text-[9px] font-bold text-background">
                      <X aria-hidden className="size-3" />
                    </span>
                    Booked
                  </li>
                </ul>

                <div className="mt-5 space-y-5">
                  {visibleCoaches.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No coaches in this class for this train.</p>
                  ) : (
                    visibleCoaches.map((coach) => (
                      <CoachSeatGrid
                        key={coach.id}
                        coachCode={coach.code}
                        coachClass={coach.class}
                        layout={coach.layout}
                        seats={coach.seats}
                      />
                    ))
                  )}
                </div>
              </>
            ) : seatsState.status === "loading" ? (
              <div className="mt-5 space-y-3" role="status" aria-label="Loading seats">
                <LoaderRows />
              </div>
            ) : seatsState.status === "unavailable" ? (
              <p role="status" className="mt-4 rounded-2xl bg-secondary/60 px-4 py-3 text-sm text-foreground">
                {seatsState.message}
              </p>
            ) : seatsState.status === "error" ? (
              <div role="alert" className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-4">
                <p className="text-sm text-foreground">
                  {seatsState.error.code === "INVENTORY_NOT_SEEDED"
                    ? "Seat inventory for this schedule is incomplete. An admin needs to repair it before seats can be shown."
                    : seatsState.error.message || "Could not load seat availability."}
                </p>
                <Button type="button" variant="outline" size="sm" className="mt-3 h-9 rounded-lg" onClick={loadSeats}>
                  Try again
                </Button>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                {journey.status !== "scheduled"
                  ? "This journey's seats are not on sale."
                  : "Select a segment above to load seats."}
              </p>
            )}
          </section>
        </div>

        {/* Summary / fares sidebar */}
        <aside className="space-y-6 lg:sticky lg:top-24">
          <section aria-label="Journey summary" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="font-heading text-xl tracking-tight text-foreground">Journey summary</h2>
            {segment ? (
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">From</dt>
                  <dd className="text-right font-semibold text-foreground">
                    {segment.fromStop.station?.code} · {formatTimeDhaka(segment.departureTime)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">To</dt>
                  <dd className="text-right font-semibold text-foreground">
                    {segment.toStop.station?.code} · {formatTimeDhaka(segment.arrivalTime)}
                    {dayOffsetLabel(segment.departureTime, segment.arrivalTime) ? (
                      <span className="ml-1 text-xs font-medium text-muted-foreground">
                        {dayOffsetLabel(segment.departureTime, segment.arrivalTime)}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">Duration</dt>
                  <dd className="font-semibold text-foreground">{formatDuration(segment.durationMin)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">Distance</dt>
                  <dd className="font-semibold text-foreground">{segment.distanceKm} km</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">Date</dt>
                  <dd className="font-semibold text-foreground">{formatServiceDate(journey.date)}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-4 text-sm text-destructive">{segmentError ?? "Pick a valid segment."}</p>
            )}
            <Link
              href={`/trains/${journey.id}/seats?${new URLSearchParams({
                ...(search.origin ? { origin: search.origin } : {}),
                ...(search.destination ? { destination: search.destination } : {}),
                ...(search.date ? { date: search.date } : {}),
                fromIdx: String(fromIdx),
                toIdx: String(toIdx),
                passengers: String(passengers),
                ...(selectedClass !== "all" ? { class: selectedClass } : {}),
              }).toString()}`}
              aria-disabled={!isBookable ? true : undefined}
              className={cn(
                "mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none",
                !isBookable && "pointer-events-none opacity-50",
              )}
            >
              Choose seats for this segment
            </Link>
            <p className="mt-3 text-xs text-muted-foreground">
              Pick seats, confirm passenger details, and they are held for 10 minutes
              while you pay in the next step.
            </p>
          </section>

          <section aria-label="Fares by class" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="font-heading text-xl tracking-tight text-foreground">Fares</h2>
            <div className="mt-4">
              <span id="detail-passengers-label" className="text-sm font-medium text-foreground">
                Passengers
              </span>
              <div role="group" aria-labelledby="detail-passengers-label" className="mt-1.5 flex h-11 items-center justify-between rounded-xl border border-border bg-background shadow-sm">
                <button
                  type="button"
                  disabled={passengers <= 1}
                  aria-label="Remove one passenger"
                  onClick={() => setPassengers((value) => Math.max(1, value - 1))}
                  className="grid size-11 place-items-center rounded-l-xl transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus aria-hidden className="size-4" />
                </button>
                <span className="text-[0.95rem] font-semibold" aria-live="polite">
                  {passengers} {passengers === 1 ? "passenger" : "passengers"}
                </span>
                <button
                  type="button"
                  disabled={passengers >= 6}
                  aria-label="Add one passenger"
                  onClick={() => setPassengers((value) => Math.min(6, value + 1))}
                  className="grid size-11 place-items-center rounded-r-xl transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus aria-hidden className="size-4" />
                </button>
              </div>
            </div>

            <ul className="mt-4 divide-y divide-border">
              {SEAT_CLASSES.map((seatClass) => {
                const available = seats?.availability[seatClass];
                const coachCount = journey.coaches.filter(
                  (coach) => coach.class === seatClass,
                ).length;
                const isSelected =
                  selectedClass === seatClass ||
                  (selectedClass === "all" && classParam === seatClass);
                return (
                  <li key={seatClass}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedClass(seatClass)}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        isSelected ? "bg-secondary/70" : "hover:bg-secondary/40",
                      )}
                    >
                      <span>
                        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                          {SEAT_CLASS_LABELS[seatClass]}
                          {isSelected ? <BadgeCheck aria-hidden className="size-4 text-primary" /> : null}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {coachCount === 0
                            ? "Not offered on this train"
                            : available === undefined
                              ? `${journey.coaches.filter((c) => c.class === seatClass).reduce((sum, c) => sum + c.seatCount, 0)} seats`
                              : available === 0
                                ? "Sold out for this segment"
                                : `${available} available for this segment`}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block text-base font-bold text-foreground">
                          {formatFare(journey.fareByClass[seatClass])}
                        </span>
                        {passengers > 1 ? (
                          <span className="block text-xs text-muted-foreground">
                            {formatFare(journey.fareByClass[seatClass], passengers)} total
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Fares are per passenger in {journey.currency}. Availability above counts live
              seats for your selected segment.
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}

function LoaderRows() {
  return (
    <div aria-hidden>
      {[0, 1, 2].map((index) => (
        <div key={index} className="mb-3 h-24 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />
      ))}
    </div>
  );
}

interface CoachSeatGridProps {
  coachCode: string;
  coachClass: SeatClass;
  layout: { rows: number; columns: number; aisleAfter: number };
  seats: ScheduleSeats["coaches"][number]["seats"];
}

function CoachSeatGrid({ coachCode, coachClass, layout, seats }: CoachSeatGridProps) {
  const availableCount = seats.filter((seat) => seat.status === "available").length;
  const rows = new Map<number, typeof seats>();
  for (const seat of seats) {
    const rowSeats = rows.get(seat.position.row) ?? [];
    rowSeats.push(seat);
    rows.set(seat.position.row, rowSeats);
  }
  const sortedRows = [...rows.entries()].sort((a, b) => a[0] - b[0]);

  return (
    <div className="rounded-2xl border border-border bg-background/60 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-foreground">
          Coach {coachCode}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {SEAT_CLASS_LABELS[coachClass]}
          </span>
        </h3>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {availableCount} of {seats.length} available
        </p>
      </div>

      {sortedRows.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No seats in this coach.</p>
      ) : (
        <div className="mt-4 overflow-x-auto pb-1">
          <div className="flex min-w-max flex-col gap-1.5" role="group" aria-label={`Seats in coach ${coachCode}`}>
            {sortedRows.map(([rowNumber, rowSeats]) => (
              <div key={rowNumber} className="flex items-center gap-1.5">
                <span aria-hidden className="w-6 shrink-0 text-right text-xs font-medium text-muted-foreground tabular-nums">
                  {rowNumber}
                </span>
                {[...rowSeats]
                  .sort((a, b) => a.position.column - b.position.column)
                  .map((seat) => (
                    <span key={seat.id} className="contents">
                      {layout.aisleAfter > 0 && seat.position.column === layout.aisleAfter + 1 ? (
                        <span aria-hidden className="w-4 shrink-0" />
                      ) : null}
                      <button
                        type="button"
                        disabled
                        aria-label={`Seat ${seat.number} in coach ${coachCode}, ${seat.status}`}
                        title={`Seat ${seat.number} (${coachClass}) — ${seat.status}`}
                        className={cn(
                          "relative grid size-9 shrink-0 place-items-center rounded-lg border text-[11px] font-bold transition",
                          seat.status === "available" &&
                            "border-emerald-600/50 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
                          seat.status === "held" &&
                            "border-amber-500/60 bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
                          seat.status === "booked" &&
                            "border-foreground bg-foreground text-background opacity-70",
                        )}
                      >
                        <span className={cn(seat.status === "booked" && "line-through")}>
                          {seat.number}
                        </span>
                        {seat.status === "held" ? (
                          <Clock3 aria-hidden className="absolute -top-1 -right-1 size-3 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-200" />
                        ) : null}
                        {seat.status === "booked" ? (
                          <X aria-hidden className="absolute -top-1 -right-1 size-3 rounded-full bg-foreground text-background" />
                        ) : null}
                      </button>
                    </span>
                  ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
