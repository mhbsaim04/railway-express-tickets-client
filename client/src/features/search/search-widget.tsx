"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  CalendarDays,
  ChevronDown,
  MapPin,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { STATIONS, type StationOption } from "@/features/search/stations";
import { cn } from "@/lib/utils";

type FieldErrors = Partial<Record<"from" | "to" | "date", string>>;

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
  onChange: (code: string) => void;
}

function StationField({
  id,
  label,
  value,
  error,
  options,
  onChange,
}: StationFieldProps) {
  const errorId = `${id}-error`;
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
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            "h-12 w-full appearance-none rounded-xl border border-border bg-background pr-9 pl-10 text-[0.95rem] font-medium text-foreground shadow-sm transition hover:border-ring/50 focus:border-ring focus:ring-2 focus:ring-ring/40 focus:outline-none",
            error && "border-destructive focus:border-destructive focus:ring-destructive/30",
          )}
        >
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
  const [from, setFrom] = useState("DAC");
  const [to, setTo] = useState("CTG");
  const [date, setDate] = useState("");
  const [minDate, setMinDate] = useState<string | undefined>(undefined);
  const [errors, setErrors] = useState<FieldErrors>({});

  // Default to tomorrow, set client-side only to avoid hydration mismatch.
  useEffect(() => {
    setDate((current) => current || tomorrowISO());
    setMinDate(toLocalISO(new Date()));
  }, []);

  function swapStations() {
    setFrom(to);
    setTo(from);
    setErrors((current) => ({ date: current.date }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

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
      <div className="grid items-start gap-3 lg:grid-cols-[1fr_auto_1fr_0.75fr_auto]">
        <div>
          <StationField
            id="journey-from"
            label="From"
            value={from}
            error={errors.from}
            options={STATIONS}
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
            aria-label="Swap origin and destination"
            className="relative z-10 grid size-10 shrink-0 place-items-center rounded-full border border-border bg-card text-primary shadow-sm transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 motion-reduce:active:scale-100"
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
            options={STATIONS}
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
            className="h-12 w-full rounded-xl px-6 text-[0.95rem] font-semibold shadow-sm lg:w-auto"
          >
            <Search aria-hidden data-icon="inline-start" />
            Search trains
          </Button>
        </div>
      </div>
    </form>
  );
}
