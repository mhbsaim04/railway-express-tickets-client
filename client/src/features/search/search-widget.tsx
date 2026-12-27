"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  CalendarDays,
  ChevronDown,
  LoaderCircle,
  MapPin,
  Minus,
  Plus,
  Search,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StationOption } from "@/features/search/stations";
import { listPublicStations } from "@/services/station.service";
import { SEAT_CLASS_LABELS, SEAT_CLASSES, type SeatClass } from "@/types/catalog";
import { cn } from "@/lib/utils";

type FieldErrors = Partial<Record<"from" | "to" | "date", string>>;
type StationsStatus = "loading" | "ready" | "error";

function toLocalISO(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function tomorrowISO(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return toLocalISO(tomorrow);
}

interface StationFieldProps {
  id: string;
  label: string;
  value: string;
  error?: string;
  options: StationOption[];
  disabled: boolean;
  placeholder: string;
  onChange: (code: string) => void;
}

function StationField({
  id,
  label,
  value,
  error,
  options,
  disabled,
  placeholder,
  onChange,
}: StationFieldProps) {
  const errorId = `${id}-error`;
  const hasValue = options.some((station) => station.code === value);
  return (
    <div>
      <label
        htmlFor={id}
        className="text-sm font-medium text-foreground"
      >
        {label}
      </label>
      <div className="relative mt-1.5">
        <MapPin
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <select
          id={id}
          value={hasValue ? value : ""}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            "h-12 w-full appearance-none rounded-xl border border-border bg-background pr-9 pl-10 text-[0.95rem] font-medium text-foreground shadow-sm transition hover:border-ring/50 focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none disabled:cursor-not-allowed disabled:opacity-65",
            error && "border-destructive focus:border-destructive focus:ring-destructive/30",
          )}
        >
          {hasValue ? null : <option value="">{placeholder}</option>}
          {options.map((station) => (
            <option key={station.code} value={station.code}>
              {station.city} — {station.name} ({station.code})
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
      </div>
      {error ? (
        <p id={errorId} className="mt-1.5 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function SearchWidget() {
  const router = useRouter();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [date, setDate] = useState("");
  const [seatClass, setSeatClass] = useState<SeatClass | "">("");
  const [passengers, setPassengers] = useState(1);
  const [minDate, setMinDate] = useState<string | undefined>(undefined);
  const [errors, setErrors] = useState<FieldErrors>({});

  const [stations, setStations] = useState<StationOption[]>([]);
  const [stationsStatus, setStationsStatus] =
    useState<StationsStatus>("loading");
  const [stationsError, setStationsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Default to tomorrow, set client-side only to avoid hydration mismatch.
  useEffect(() => {
    setDate((current) => current || tomorrowISO());
    setMinDate(toLocalISO(new Date()));
  }, []);

  // Stations come from the live catalog (GET /api/v1/stations); there is no
  // hardcoded fallback, so retired or renamed stations never appear stale.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setStationsStatus("loading");
    setStationsError(null);

    listPublicStations(controller.signal)
      .then((items) => {
        if (!active) return;
        const options: StationOption[] = items.map((station) => ({
          code: station.code,
          name: station.name,
          city: station.city,
        }));
        setStations(options);
        setStationsStatus("ready");
        setFrom((current) => current || options[0]?.code || "");
        setTo((current) => current || options[1]?.code || "");
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        setStationsError(
          error instanceof Error
            ? error.message
            : "Could not load stations right now.",
        );
        setStationsStatus("error");
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadKey]);

  const retryStations = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  const stationChoicesReady = stationsStatus === "ready" && stations.length >= 2;

  const placeholder =
    stationsStatus === "loading"
      ? "Loading stations…"
      : stationsStatus === "error"
        ? "Stations unavailable"
        : "No stations available";

  function swapStations() {
    if (!stationChoicesReady) return;
    setFrom(to);
    setTo(from);
    setErrors((current) => ({ date: current.date }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!stationChoicesReady) {
      return;
    }

    const nextErrors: FieldErrors = {};
    if (!from) nextErrors.from = "Select a departure station.";
    if (!to) nextErrors.to = "Select an arrival station.";
    if (from && to && from === to) {
      nextErrors.to = "Choose two different stations.";
    }
    if (!date) {
      nextErrors.date = "Choose a journey date.";
    } else if (minDate && date < minDate) {
      nextErrors.date = "Choose today or a future date.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      const firstInvalidId = nextErrors.from
        ? "journey-from"
        : nextErrors.to
          ? "journey-to"
          : "journey-date";
      document.getElementById(firstInvalidId)?.focus();
      return;
    }

    setErrors({});
    const params = new URLSearchParams({
      origin: from,
      destination: to,
      date,
    });
    if (seatClass) params.set("class", seatClass);
    if (passengers > 1) params.set("passengers", String(passengers));
    router.push(`/search?${params.toString()}`);
  }

  const errorId = "journey-date-error";

  return (
    <form
      noValidate
      aria-label="Search trains"
      onSubmit={handleSubmit}
      className="rounded-3xl bg-card p-4 text-card-foreground shadow-2xl shadow-pine/30 ring-1 ring-black/5 sm:p-5"
    >
      {stationsStatus === "error" ? (
        <div
          role="alert"
          className="mb-3 flex flex-col gap-2 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between"
        >
          <span>
            <span className="font-semibold text-destructive">
              Couldn&apos;t load stations.
            </span>{" "}
            {stationsError ?? "Check your connection and try again."}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={retryStations}
            className="self-start rounded-lg sm:self-auto"
          >
            Retry
          </Button>
        </div>
      ) : null}

      {stationsStatus === "ready" && stations.length < 2 ? (
        <div
          role="status"
          className="mb-3 rounded-2xl border border-border bg-secondary/60 px-4 py-3 text-sm text-foreground"
        >
          <span className="font-semibold">Timetable not published yet.</span>{" "}
          Journey search opens once at least two stations are active.
        </div>
      ) : null}

      <div className="grid items-start gap-3 lg:grid-cols-[1fr_auto_1fr_0.75fr_auto]">
        <div>
          <StationField
            id="journey-from"
            label="From"
            value={from}
            error={errors.from}
            options={stations}
            disabled={!stationChoicesReady}
            placeholder={placeholder}
            onChange={(code) => {
              setFrom(code);
              setErrors((current) => ({ ...current, from: undefined, to: undefined }));
            }}
          />
        </div>

        <div className="relative flex h-10 items-center justify-center lg:mt-7 lg:h-auto">
          <span
            aria-hidden
            className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border lg:hidden"
          />
          <span
            aria-hidden
            className="absolute inset-x-0 top-1/2 hidden h-px -translate-y-1/2 bg-border lg:block"
          />
          <button
            type="button"
            onClick={swapStations}
            disabled={!stationChoicesReady}
            aria-label="Swap origin and destination"
            className="relative z-10 grid size-10 shrink-0 place-items-center rounded-full border border-border bg-card text-primary shadow-sm transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 disabled:cursor-not-allowed disabled:opacity-55 motion-reduce:active:scale-100"
          >
            <ArrowLeftRight
              aria-hidden
              className="size-4 rotate-90 lg:rotate-0"
            />
          </button>
        </div>

        <div>
          <StationField
            id="journey-to"
            label="To"
            value={to}
            error={errors.to}
            options={stations}
            disabled={!stationChoicesReady}
            placeholder={placeholder}
            onChange={(code) => {
              setTo(code);
              setErrors((current) => ({ ...current, to: undefined }));
            }}
          />
        </div>

        <div>
          <label
            htmlFor="journey-date"
            className="text-sm font-medium text-foreground"
          >
            Journey date
          </label>
          <div className="relative mt-1.5">
            <CalendarDays
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              id="journey-date"
              type="date"
              value={date}
              min={minDate}
              aria-invalid={errors.date ? true : undefined}
              aria-describedby={errors.date ? errorId : undefined}
              onChange={(event) => {
                setDate(event.target.value);
                setErrors((current) => ({ ...current, date: undefined }));
              }}
              className={cn(
                "h-12 w-full rounded-xl border border-border bg-background pr-3 pl-10 text-[0.95rem] font-medium text-foreground shadow-sm transition [color-scheme:light] hover:border-ring/50 focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none",
                errors.date &&
                  "border-destructive focus:border-destructive focus:ring-destructive/30",
              )}
            />
          </div>
          {errors.date ? (
            <p id={errorId} className="mt-1.5 text-sm text-destructive">
              {errors.date}
            </p>
          ) : null}
        </div>

        <div className="lg:mt-7">
          <Button
            type="submit"
            size="lg"
            disabled={!stationChoicesReady}
            className="h-12 w-full rounded-xl px-6 text-[0.95rem] font-semibold shadow-sm lg:w-auto"
          >
            {stationsStatus === "loading" ? (
              <LoaderCircle
                aria-hidden
                data-icon="inline-start"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Search aria-hidden data-icon="inline-start" />
            )}
            Search trains
          </Button>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-end sm:gap-4">
        <div className="sm:w-52">
          <label
            htmlFor="journey-class"
            className="text-sm font-medium text-foreground"
          >
            Coach class
          </label>
          <div className="relative mt-1.5">
            <select
              id="journey-class"
              value={seatClass}
              disabled={!stationChoicesReady}
              onChange={(event) =>
                setSeatClass(event.target.value as SeatClass | "")
              }
              className="h-11 w-full appearance-none rounded-xl border border-border bg-background pr-9 pl-3.5 text-[0.95rem] font-medium text-foreground shadow-sm transition hover:border-ring/50 focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none disabled:cursor-not-allowed disabled:opacity-65"
            >
              <option value="">All classes</option>
              {SEAT_CLASSES.map((seatClassOption) => (
                <option key={seatClassOption} value={seatClassOption}>
                  {SEAT_CLASS_LABELS[seatClassOption]}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden
              className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
          </div>
        </div>

        <div className="sm:w-44">
          <span className="text-sm font-medium text-foreground" id="journey-passengers-label">
            Passengers
          </span>
          <div
            role="group"
            aria-labelledby="journey-passengers-label"
            className="mt-1.5 flex h-11 items-center justify-between rounded-xl border border-border bg-background shadow-sm"
          >
            <button
              type="button"
              onClick={() => setPassengers((value) => Math.max(1, value - 1))}
              disabled={!stationChoicesReady || passengers <= 1}
              aria-label="Remove one passenger"
              className="grid size-11 shrink-0 place-items-center rounded-l-xl text-foreground transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Minus aria-hidden className="size-4" />
            </button>
            <span className="flex items-center gap-1.5 text-[0.95rem] font-semibold text-foreground">
              <Users aria-hidden className="size-4 text-muted-foreground" />
              <span aria-live="polite">
                {passengers} {passengers === 1 ? "passenger" : "passengers"}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setPassengers((value) => Math.min(6, value + 1))}
              disabled={!stationChoicesReady || passengers >= 6}
              aria-label="Add one passenger"
              className="grid size-11 shrink-0 place-items-center rounded-r-xl text-foreground transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus aria-hidden className="size-4" />
            </button>
          </div>
        </div>

        <p className="text-xs text-muted-foreground sm:ml-auto sm:max-w-56 sm:pb-2.5">
          We only show trains with enough seats together for your group in the
          chosen class.
        </p>
      </div>
    </form>
  );
}
