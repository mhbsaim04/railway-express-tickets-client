"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Minus,
  Plus,
  Search,
  TrainFront,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api-client";
import { listPublicStations } from "@/services/station.service";
import { searchSchedules } from "@/services/schedule.service";
import { SEAT_CLASS_LABELS, SEAT_CLASSES, type SeatClass } from "@/types/catalog";
import type { PublicStation } from "@/types/catalog";
import type {
  ScheduleSearchItem,
  ScheduleSort,
} from "@/types/schedule";
import type { ApiMeta } from "@/types/api";
import { cn } from "@/lib/utils";
import {
  addDaysISO,
  formatServiceDate,
  isValidISODate,
  todayDhakaISO,
} from "./format";
import { TrainResultCard } from "./train-result-card";

const SORT_OPTIONS: Array<{ value: ScheduleSort; label: string }> = [
  { value: "departureAsc", label: "Earliest departure" },
  { value: "departureDesc", label: "Latest departure" },
  { value: "durationAsc", label: "Shortest journey" },
  { value: "fareAsc", label: "Lowest fare" },
  { value: "fareDesc", label: "Highest fare" },
];

const WEEKDAY_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
});

function weekdayLabel(dateString: string): string {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? dateString : WEEKDAY_FORMAT.format(date);
}

function parseClassParam(value: string | null): SeatClass | undefined {
  return SEAT_CLASSES.includes(value as SeatClass)
    ? (value as SeatClass)
    : undefined;
}

function parsePassengersParam(value: string | null): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 6 ? parsed : 1;
}

function parseSortParam(value: string | null): ScheduleSort {
  return SORT_OPTIONS.some((option) => option.value === value)
    ? (value as ScheduleSort)
    : "departureAsc";
}

function parsePageParam(value: string | null): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

interface ResultsState {
  status: "loading" | "ready" | "error";
  items: ScheduleSearchItem[];
  meta: ApiMeta | null;
  error: ApiError | null;
}

const LOADING_STATE: ResultsState = {
  status: "loading",
  items: [],
  meta: null,
  error: null,
};

export interface SearchInitialParams {
  origin: string;
  destination: string;
  date: string;
  class: string;
  passengers: string;
  sort: string;
  page: string;
}

export function SearchResults({ initial }: { initial: SearchInitialParams }) {
  const router = useRouter();
  const pathname = usePathname();

  const today = useMemo(() => todayDhakaISO(), []);

  const origin = initial.origin.trim().toUpperCase();
  const destination = initial.destination.trim().toUpperCase();
  const date = initial.date;
  const classParam = parseClassParam(initial.class || null);
  const passengersParam = parsePassengersParam(initial.passengers || null);
  const sortParam = parseSortParam(initial.sort || null);
  const pageParam = parsePageParam(initial.page || null);
  const [reloadKey, setReloadKey] = useState(0);

  const invalidReason = useMemo<string | null>(() => {
    if (!/^[A-Z]{3,5}$/.test(origin) || !/^[A-Z]{3,5}$/.test(destination)) {
      return "Choose a departure and an arrival station to search trains.";
    }
    if (origin === destination) {
      return "Origin and destination must be two different stations.";
    }
    if (!isValidISODate(date)) {
      return "Choose a valid journey date.";
    }
    if (date < today) {
      return "Journey date must be today or later.";
    }
    return null;
  }, [origin, destination, date, today]);

  // ----- stations for the modify-search form -----
  const [stations, setStations] = useState<PublicStation[]>([]);
  const [stationsReady, setStationsReady] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    listPublicStations(controller.signal)
      .then((items) => {
        setStations(items);
        setStationsReady(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setStationsReady(false);
      });
    return () => controller.abort();
  }, []);

  // ----- modify-search form (local until submitted) -----
  const [formFrom, setFormFrom] = useState(origin);
  const [formTo, setFormTo] = useState(destination);
  const [formDate, setFormDate] = useState(date || today);
  const [formError, setFormError] = useState<string | null>(null);

  const searchKey = JSON.stringify(initial);
  useEffect(() => {
    setFormFrom(origin);
    setFormTo(destination);
    setFormDate(date || today);
    setFormError(null);
    // Sync only when the URL changes (widget submit, chips, pagination).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey]);

  const updateUrl = useCallback(
    (
      patch: Record<string, string | number | undefined>,
      mode: "push" | "replace" = "replace",
    ) => {
      const next = new URLSearchParams();
      for (const [key, value] of Object.entries(initial)) {
        if (value) next.set(key, value);
      }
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === "") next.delete(key);
        else next.set(key, String(value));
      }
      if (!("page" in patch)) next.delete("page");
      const qs = next.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (mode === "push") router.push(url);
      else router.replace(url);
    },
    // `initial` is a fresh object on each server render; its serialized form
    // is the actual dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pathname, router, searchKey],
  );

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!formFrom || !formTo) {
      setFormError("Select both a departure and an arrival station.");
      return;
    }
    if (formFrom === formTo) {
      setFormError("Origin and destination must be two different stations.");
      return;
    }
    if (!isValidISODate(formDate)) {
      setFormError("Choose a valid journey date.");
      return;
    }
    if (formDate < today) {
      setFormError("Journey date must be today or later.");
      return;
    }
    setFormError(null);
    updateUrl(
      { origin: formFrom, destination: formTo, date: formDate, page: 1 },
      "push",
    );
  }

  function swapFormStations() {
    setFormFrom(formTo);
    setFormTo(formFrom);
    setFormError(null);
  }

  // ----- results fetch -----
  const [results, setResults] = useState<ResultsState>(LOADING_STATE);

  useEffect(() => {
    if (invalidReason) return;
    const controller = new AbortController();
    setResults((current) =>
      current.status === "ready" ? { ...current, status: "loading" } : LOADING_STATE,
    );
    searchSchedules(
      {
        origin,
        destination,
        date,
        class: classParam,
        passengers: passengersParam > 1 ? passengersParam : undefined,
        sort: sortParam,
        page: pageParam,
        limit: 20,
      },
      controller.signal,
    )
      .then((page) => {
        if (controller.signal.aborted) return;
        setResults({ status: "ready", items: page.items, meta: page.meta, error: null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setResults({
          status: "error",
          items: [],
          meta: null,
          error:
            error instanceof ApiError
              ? error
              : new ApiError(0, {}, "Could not load trains right now."),
        });
      });
    return () => controller.abort();
    // classParam/passengersParam/sortParam/pageParam are derived from the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, destination, date, searchKey, reloadKey, invalidReason]);

  const totalPages = results.meta?.totalPages ?? 0;
  const hasNext = results.meta?.hasNext ?? false;
  const filtersActive = Boolean(classParam) || passengersParam > 1;
  const nearbyDates = useMemo(() => {
    if (!isValidISODate(date)) return [];
    return [-2, -1, 0, 1, 2].map((offset) => addDaysISO(date, offset));
  }, [date]);

  const selectClassName =
    "h-11 w-full appearance-none rounded-xl border border-border bg-background pr-9 pl-3.5 text-[0.95rem] font-medium text-foreground shadow-sm transition hover:border-ring/50 focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none disabled:cursor-not-allowed disabled:opacity-65";

  return (
    <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <div className="max-w-2xl">
        <p className="text-sm font-semibold tracking-wide text-primary uppercase">
          Train search
        </p>
        <h1 className="mt-2 font-heading text-4xl leading-[1.05] tracking-tight text-foreground sm:text-5xl">
          {origin && destination && !invalidReason
            ? `${origin} to ${destination}`
            : "Find your train"}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground" aria-live="polite">
          {invalidReason
            ? invalidReason
            : results.status === "ready"
              ? `${results.meta?.total ?? 0} ${(results.meta?.total ?? 0) === 1 ? "train" : "trains"} · ${formatServiceDate(date)}${passengersParam > 1 ? ` · ${passengersParam} passengers` : ""}`
              : "Searching scheduled trains for your journey…"}
        </p>
      </div>

      {/* Modify-search form */}
      <form
        noValidate
        onSubmit={handleFormSubmit}
        aria-label="Modify train search"
        className="mt-6 rounded-3xl bg-card p-4 shadow-sm ring-1 ring-black/5 sm:p-5"
      >
        <div className="grid items-end gap-3 md:grid-cols-[1fr_auto_1fr_0.8fr_auto]">
          <div>
            <label htmlFor="modify-from" className="text-sm font-medium text-foreground">
              From
            </label>
            <div className="relative mt-1.5">
              <select
                id="modify-from"
                value={formFrom}
                disabled={!stationsReady}
                onChange={(event) => setFormFrom(event.target.value)}
                className={selectClassName}
              >
                {formFrom ? null : <option value="">Select station</option>}
                {stations.map((station) => (
                  <option key={station.code} value={station.code}>
                    {station.city} — {station.name} ({station.code})
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
            </div>
          </div>

          <button
            type="button"
            onClick={swapFormStations}
            disabled={!stationsReady}
            aria-label="Swap origin and destination"
            className="grid size-10 place-items-center justify-self-center rounded-full border border-border bg-card text-primary shadow-sm transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55"
          >
            <ArrowLeftRight aria-hidden className="size-4 rotate-90 md:rotate-0" />
          </button>

          <div>
            <label htmlFor="modify-to" className="text-sm font-medium text-foreground">
              To
            </label>
            <div className="relative mt-1.5">
              <select
                id="modify-to"
                value={formTo}
                disabled={!stationsReady}
                onChange={(event) => setFormTo(event.target.value)}
                className={selectClassName}
              >
                {formTo ? null : <option value="">Select station</option>}
                {stations.map((station) => (
                  <option key={station.code} value={station.code}>
                    {station.city} — {station.name} ({station.code})
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
            </div>
          </div>

          <div>
            <label htmlFor="modify-date" className="text-sm font-medium text-foreground">
              Date
            </label>
            <div className="relative mt-1.5">
              <CalendarDays aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="modify-date"
                type="date"
                value={formDate}
                min={today}
                onChange={(event) => setFormDate(event.target.value)}
                className="h-11 w-full rounded-xl border border-border bg-background pr-3 pl-10 text-[0.95rem] font-medium text-foreground shadow-sm transition [color-scheme:light] hover:border-ring/50 focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none"
              />
            </div>
          </div>

          <Button type="submit" className="h-11 rounded-xl px-5 font-semibold shadow-sm">
            <Search aria-hidden data-icon="inline-start" />
            Search
          </Button>
        </div>

        {formError ? (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {formError}
          </p>
        ) : null}

        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-end sm:gap-4">
          <div className="sm:w-52">
            <label htmlFor="modify-class" className="text-sm font-medium text-foreground">
              Coach class
            </label>
            <div className="relative mt-1.5">
              <select
                id="modify-class"
                value={classParam ?? ""}
                onChange={(event) =>
                  updateUrl({ class: event.target.value || undefined })
                }
                className={selectClassName}
              >
                <option value="">All classes</option>
                {SEAT_CLASSES.map((seatClass) => (
                  <option key={seatClass} value={seatClass}>
                    {SEAT_CLASS_LABELS[seatClass]}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
            </div>
          </div>

          <div className="sm:w-44">
            <span id="modify-passengers-label" className="text-sm font-medium text-foreground">
              Passengers
            </span>
            <div
              role="group"
              aria-labelledby="modify-passengers-label"
              className="mt-1.5 flex h-11 items-center justify-between rounded-xl border border-border bg-background shadow-sm"
            >
              <button
                type="button"
                disabled={passengersParam <= 1}
                aria-label="Remove one passenger"
                onClick={() =>
                  updateUrl({ passengers: passengersParam - 1 > 1 ? passengersParam - 1 : undefined })
                }
                className="grid size-11 shrink-0 place-items-center rounded-l-xl text-foreground transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Minus aria-hidden className="size-4" />
              </button>
              <span className="text-[0.95rem] font-semibold text-foreground" aria-live="polite">
                {passengersParam}
              </span>
              <button
                type="button"
                disabled={passengersParam >= 6}
                aria-label="Add one passenger"
                onClick={() => updateUrl({ passengers: passengersParam + 1 })}
                className="grid size-11 shrink-0 place-items-center rounded-r-xl text-foreground transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus aria-hidden className="size-4" />
              </button>
            </div>
          </div>

          <div className="sm:ml-auto sm:w-56">
            <label htmlFor="modify-sort" className="text-sm font-medium text-foreground">
              Sort by
            </label>
            <div className="relative mt-1.5">
              <select
                id="modify-sort"
                value={sortParam}
                onChange={(event) =>
                  updateUrl({
                    sort: event.target.value === "departureAsc" ? undefined : event.target.value,
                  })
                }
                className={selectClassName}
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
            </div>
          </div>
        </div>
      </form>

      {/* Nearby dates */}
      {nearbyDates.length > 0 && !invalidReason ? (
        <div
          className="mt-5 flex gap-2 overflow-x-auto pb-1"
          role="group"
          aria-label="Nearby dates"
        >
          {nearbyDates.map((candidate) => {
            const isActive = candidate === date;
            const isPast = candidate < today;
            return (
              <button
                key={candidate}
                type="button"
                disabled={isPast}
                aria-current={isActive ? "date" : undefined}
                onClick={() => updateUrl({ date: candidate, page: 1 }, "push")}
                className={cn(
                  "shrink-0 rounded-2xl border px-4 py-2.5 text-sm font-semibold whitespace-nowrap shadow-sm transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  isActive
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:border-ring/50",
                  isPast && "cursor-not-allowed opacity-40 hover:border-border",
                )}
              >
                {weekdayLabel(candidate)}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Results */}
      <section aria-label="Matching trains" className="mt-6" aria-busy={results.status === "loading"}>
        {invalidReason ? (
          <div className="rounded-3xl border border-border bg-card px-6 py-12 text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full bg-secondary text-primary">
              <TrainFront aria-hidden className="size-5" />
            </span>
            <h2 className="mt-4 font-heading text-2xl tracking-tight text-foreground">
              Check your search
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
              {invalidReason}
            </p>
          </div>
        ) : results.status === "error" && results.error ? (
          <div role="alert" className="rounded-3xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
            <h2 className="font-heading text-2xl tracking-tight text-foreground">
              {results.error.code === "INVALID_ROUTE"
                ? "No route runs between those stations"
                : "Couldn't load trains"}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
              {results.error.code === "INVALID_ROUTE"
                ? "Try swapping origin and destination, or pick stations on the same route."
                : results.error.message || "Check your connection and try again."}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {results.error.code === "INVALID_ROUTE" ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 rounded-xl"
                  onClick={() =>
                    updateUrl({ origin: destination, destination: origin, page: 1 }, "push")
                  }
                >
                  <ArrowLeftRight aria-hidden />
                  Swap stations
                </Button>
              ) : null}
              <Button
                type="button"
                className="h-10 rounded-xl font-semibold"
                onClick={() => setReloadKey((key) => key + 1)}
              >
                Try again
              </Button>
            </div>
          </div>
        ) : results.status === "loading" && results.items.length === 0 ? (
          <div className="space-y-4" aria-hidden>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="animate-pulse rounded-3xl border border-border bg-card p-6 motion-reduce:animate-none"
              >
                <div className="h-5 w-48 rounded bg-muted" />
                <div className="mt-5 flex items-center gap-5">
                  <div className="h-9 w-24 rounded bg-muted" />
                  <div className="h-px flex-1 bg-muted" />
                  <div className="h-9 w-24 rounded bg-muted" />
                </div>
                <div className="mt-5 flex gap-2">
                  <div className="h-16 flex-1 rounded-2xl bg-muted" />
                  <div className="h-16 flex-1 rounded-2xl bg-muted" />
                </div>
              </div>
            ))}
            <span className="sr-only">Loading trains…</span>
          </div>
        ) : results.items.length === 0 ? (
          <div className="rounded-3xl border border-border bg-card px-6 py-12 text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full bg-secondary text-primary">
              <TrainFront aria-hidden className="size-5" />
            </span>
            <h2 className="mt-4 font-heading text-2xl tracking-tight text-foreground">
              {filtersActive ? "No trains match those filters" : "No trains on this date"}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
              {filtersActive
                ? `No ${classParam ? `${SEAT_CLASS_LABELS[classParam]} ` : ""}trains have ${passengersParam > 1 ? `${passengersParam} seats together` : "seats left"} for ${formatServiceDate(date)}. Try another class, fewer passengers, or a nearby date above.`
                : `There are no scheduled trains from ${origin} to ${destination} on ${formatServiceDate(date)}. Try a nearby date above.`}
            </p>
            {filtersActive ? (
              <Button
                type="button"
                variant="outline"
                className="mt-5 h-10 rounded-xl"
                onClick={() => updateUrl({ class: undefined, passengers: undefined, page: 1 })}
              >
                Clear filters
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            {results.status === "loading" ? (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
                Updating results…
              </p>
            ) : null}
            {results.items.map((item) => (
              <TrainResultCard
                key={`${item.id}-${classParam ?? "all"}`}
                item={item}
                passengers={passengersParam}
                preferredClass={classParam}
                originCode={origin}
                destinationCode={destination}
                date={date}
              />
            ))}
          </div>
        )}
      </section>

      {/* Pagination */}
      {!invalidReason && results.status === "ready" && totalPages > 1 ? (
        <nav aria-label="Search results pages" className="mt-8 flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-xl"
            disabled={pageParam <= 1}
            onClick={() => {
              updateUrl({ page: pageParam - 1 }, "push");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <ChevronLeft aria-hidden />
            Previous
          </Button>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Page {pageParam} of {totalPages}
          </p>
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-xl"
            disabled={!hasNext}
            onClick={() => {
              updateUrl({ page: pageParam + 1 }, "push");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            Next
            <ChevronRight aria-hidden />
          </Button>
        </nav>
      ) : null}
    </main>
  );
}
