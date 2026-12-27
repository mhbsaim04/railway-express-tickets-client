"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock3, Route as RouteIcon, TrainFront } from "lucide-react";
import { SEAT_CLASSES, SEAT_CLASS_LABELS, type SeatClass } from "@/types/catalog";
import type { ScheduleSearchItem } from "@/types/schedule";
import { cn } from "@/lib/utils";
import {
  availabilityInfo,
  dayOffsetLabel,
  formatDuration,
  formatFare,
  formatTimeDhaka,
} from "./format";

interface TrainResultCardProps {
  item: ScheduleSearchItem;
  passengers: number;
  preferredClass?: SeatClass;
  originCode: string;
  destinationCode: string;
  date: string;
}

function cheapestAvailableClass(item: ScheduleSearchItem): SeatClass {
  let best: SeatClass = SEAT_CLASSES[0];
  let bestFare = Number.POSITIVE_INFINITY;
  for (const seatClass of SEAT_CLASSES) {
    if (item.availability[seatClass] <= 0) continue;
    const fare = Number(item.fareByClass[seatClass]);
    if (fare < bestFare) {
      bestFare = fare;
      best = seatClass;
    }
  }
  if (Number.isFinite(bestFare)) return best;
  // Everything sold out: fall back to the cheapest fare overall.
  let cheapest: SeatClass = SEAT_CLASSES[0];
  let lowest = Number.POSITIVE_INFINITY;
  for (const seatClass of SEAT_CLASSES) {
    const fare = Number(item.fareByClass[seatClass]);
    if (fare < lowest) {
      lowest = fare;
      cheapest = seatClass;
    }
  }
  return cheapest;
}

export function TrainResultCard({
  item,
  passengers,
  preferredClass,
  originCode,
  destinationCode,
  date,
}: TrainResultCardProps) {
  const [selectedClass, setSelectedClass] = useState<SeatClass>(() =>
    preferredClass && item.availability[preferredClass] > 0
      ? preferredClass
      : cheapestAvailableClass(item),
  );

  const availableClasses = SEAT_CLASSES.filter(
    (seatClass) => item.seatTotals[seatClass] > 0,
  );
  const classesToShow = availableClasses.length > 0 ? availableClasses : SEAT_CLASSES;
  const selectedAvailable = item.availability[selectedClass];
  const selectedTotal = item.seatTotals[selectedClass];
  const selectedInfo = availabilityInfo(selectedAvailable);
  const progress =
    selectedTotal > 0 ? Math.round((selectedAvailable / selectedTotal) * 100) : 0;
  const plusDays = dayOffsetLabel(item.departureTime, item.arrivalTime);

  const detailParams = new URLSearchParams({
    origin: originCode,
    destination: destinationCode,
    date,
    fromIdx: String(item.route.fromIdx),
    toIdx: String(item.route.toIdx),
    class: selectedClass,
    passengers: String(passengers),
  });

  return (
    <article className="group rounded-3xl border border-border bg-card p-5 shadow-sm transition-shadow hover:shadow-md sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-secondary text-primary">
            <TrainFront aria-hidden className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-heading text-xl tracking-tight text-foreground">
                {item.train.number}
              </span>
              <span className="font-medium text-foreground">{item.train.name}</span>
            </p>
            <p className="text-xs text-muted-foreground">{item.route.name} route</p>
          </div>
        </div>
        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-secondary-foreground">
          {item.date === date ? "On this date" : item.date}
        </span>
      </div>

      <div className="mt-5 flex items-center gap-3 sm:gap-5">
        <div className="min-w-0">
          <p className="font-heading text-2xl tracking-tight text-foreground sm:text-3xl">
            {formatTimeDhaka(item.departureTime)}
          </p>
          <p className="mt-0.5 truncate text-sm font-semibold text-foreground">
            {item.route.origin.code}
            <span className="ml-1.5 font-normal text-muted-foreground">
              {item.route.origin.name}
            </span>
          </p>
          <p aria-hidden className="text-xs text-muted-foreground">
            {item.route.origin.city}
          </p>
        </div>

        <div className="min-w-0 flex-1 px-1" aria-label={`Journey duration ${formatDuration(item.durationMin)}`}>
          <p className="flex items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground">
            <Clock3 aria-hidden className="size-3.5" />
            {formatDuration(item.durationMin)}
          </p>
          <div aria-hidden className="relative mt-2 flex items-center">
            <span className="size-2 shrink-0 rounded-full border-2 border-primary bg-background" />
            <span className="h-px flex-1 bg-border" />
            <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="h-px flex-1 bg-border" />
            <span className="size-2 shrink-0 rounded-full bg-primary" />
          </div>
          <p className="mt-2 flex items-center justify-center gap-1 text-xs whitespace-nowrap text-muted-foreground">
            <RouteIcon aria-hidden className="size-3.5" />
            {item.route.distanceKm} km
          </p>
        </div>

        <div className="min-w-0 text-right">
          <p className="font-heading text-2xl tracking-tight text-foreground sm:text-3xl">
            {formatTimeDhaka(item.arrivalTime)}
            {plusDays ? (
              <span className="ml-1 align-middle text-sm font-medium text-muted-foreground">
                {plusDays}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 truncate text-sm font-semibold text-foreground">
            {item.route.destination.code}
            <span className="ml-1.5 font-normal text-muted-foreground">
              {item.route.destination.name}
            </span>
          </p>
          <p aria-hidden className="text-xs text-muted-foreground">
            {item.route.destination.city}
          </p>
        </div>
      </div>

      <div
        className="mt-5 flex flex-wrap gap-2"
        role="group"
        aria-label="Choose a coach class to preview its fare and availability"
      >
        {classesToShow.map((seatClass) => {
          const info = availabilityInfo(item.availability[seatClass]);
          const selected = seatClass === selectedClass;
          return (
            <button
              key={seatClass}
              type="button"
              aria-pressed={selected}
              onClick={() => setSelectedClass(seatClass)}
              className={cn(
                "min-w-36 flex-1 rounded-2xl border px-3.5 py-2.5 text-left transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:flex-initial",
                selected
                  ? "border-primary bg-secondary/70 shadow-sm"
                  : "border-border bg-background hover:border-ring/50",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {SEAT_CLASS_LABELS[seatClass]}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "size-2 rounded-full",
                    info.tone === "available" && "bg-emerald-600",
                    info.tone === "few" && "bg-amber-500",
                    info.tone === "soldout" && "bg-destructive",
                  )}
                />
              </span>
              <span className="mt-0.5 block text-base font-bold text-foreground">
                {formatFare(item.fareByClass[seatClass])}
                <span className="sr-only"> per passenger,</span>
              </span>
              <span
                className={cn(
                  "text-xs font-medium",
                  info.tone === "soldout" && "text-destructive",
                  info.tone === "few" && "text-amber-700 dark:text-amber-400",
                  info.tone === "available" && "text-muted-foreground",
                )}
              >
                {info.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-5 flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <p className="text-sm text-muted-foreground">
            {SEAT_CLASS_LABELS[selectedClass]} · {selectedInfo.label}
            {passengers > 1 ? (
              <>
                {" "}· total for {passengers} passengers{" "}
                <span className="font-bold text-foreground">
                  {formatFare(item.fareByClass[selectedClass], passengers)}
                </span>
              </>
            ) : (
              <>
                {" "}·{" "}
                <span className="font-bold text-foreground">
                  {formatFare(item.fareByClass[selectedClass])}
                </span>
              </>
            )}
          </p>
          {selectedTotal > 0 ? (
            <div
              aria-hidden
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width]",
                  selectedInfo.tone === "soldout" && "bg-destructive",
                  selectedInfo.tone === "few" && "bg-amber-500",
                  selectedInfo.tone === "available" && "bg-emerald-600",
                )}
                style={{ width: `${progress}%` }}
              />
            </div>
          ) : null}
        </div>
        <Link
          href={`/trains/${item.id}?${detailParams.toString()}`}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          View journey
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
    </article>
  );
}
