"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/services/api-client";
import {
  createRoute,
  listAllAdminStations,
  updateRoute,
} from "@/services/catalog.service";
import type {
  AdminStation,
  CreateRouteInput,
  Route,
  RouteStopInput,
  UpdateRouteInput,
} from "@/types/catalog";
import { cn } from "@/lib/utils";
import {
  ADMIN_PRIMARY_BUTTON,
  ButtonSpinner,
  Field,
  InlineAlert,
  Modal,
  Select,
  describeApiError,
} from "./ui";

const DECIMAL_PATTERN = /^(0|[1-9]\d*)\.\d{2}$/;
const DECIMAL_HINT =
  "Use kilometres with exactly two decimals, for example 105.00.";
const INTEGER_PATTERN = /^\d+$/;

let stopKeyCounter = 0;
function nextStopKey(): string {
  stopKeyCounter += 1;
  return `route-stop-${stopKeyCounter}`;
}

interface StopRow {
  key: string;
  stationId: string;
  distanceKm: string;
  arrivalOffsetMin: string;
  departureOffsetMin: string;
}

interface RowErrors {
  stationId?: string;
  distanceKm?: string;
  arrivalOffsetMin?: string;
  departureOffsetMin?: string;
}

interface RouteFormErrors {
  name?: string;
  stops?: string;
  rows: Record<string, RowErrors>;
}

function isDecimalString(value: string): boolean {
  return DECIMAL_PATTERN.test(value);
}

/** Converts a validated two-decimal string to integer hundredths. */
function decimalToMinor(value: string): bigint {
  const [whole, fraction] = value.split(".");
  return BigInt(whole) * BigInt(100) + BigInt(fraction);
}

function parseNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!INTEGER_PATTERN.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function rowsFromRoute(route: Route): StopRow[] {
  return route.stops.map((stop) => ({
    key: nextStopKey(),
    stationId: stop.stationId,
    distanceKm: stop.distanceKm,
    arrivalOffsetMin: String(stop.arrivalOffsetMin),
    departureOffsetMin: String(stop.departureOffsetMin),
  }));
}

function createInitialRows(): StopRow[] {
  return [
    {
      key: nextStopKey(),
      stationId: "",
      distanceKm: "0.00",
      arrivalOffsetMin: "0",
      departureOffsetMin: "0",
    },
    {
      key: nextStopKey(),
      stationId: "",
      distanceKm: "",
      arrivalOffsetMin: "",
      departureOffsetMin: "",
    },
  ];
}

/**
 * Mirrors the server's route stop rules: exactly 0..n-1 sequence in order,
 * unique active stations, non-decreasing distance and times, arrival no
 * earlier than the previous departure, arrival <= departure at each stop,
 * first departure 0, and last arrival equal to last departure.
 */
function validateRouteForm(
  values: { name: string; stops: StopRow[] },
  stationsById: Map<string, AdminStation>,
): RouteFormErrors {
  const errors: RouteFormErrors = { rows: {} };

  const trimmedName = values.name.trim();
  if (trimmedName.length === 0) {
    errors.name = "Enter the route name.";
  } else if (trimmedName.length > 120) {
    errors.name = "Keep the route name to 120 characters or fewer.";
  }

  const stops = values.stops;
  if (stops.length < 2) {
    errors.stops = "A route needs at least two stops.";
  } else if (stops.length > 200) {
    errors.stops = "A route can have at most 200 stops.";
  }

  const setRowError = (
    key: string,
    field: keyof RowErrors,
    message: string,
  ) => {
    const rowErrors = errors.rows[key] ?? {};
    if (!rowErrors[field]) rowErrors[field] = message;
    errors.rows[key] = rowErrors;
  };

  const seenStations = new Map<string, number>();
  const parsedDistances: Array<bigint | null> = [];
  const parsedArrivals: Array<number | null> = [];
  const parsedDepartures: Array<number | null> = [];

  stops.forEach((row, index) => {
    const stationId = row.stationId;
    if (!stationId) {
      setRowError(row.key, "stationId", "Choose a station for this stop.");
    } else {
      const seenAt = seenStations.get(stationId);
      if (seenAt !== undefined) {
        setRowError(
          row.key,
          "stationId",
          `Station already appears at stop ${seenAt + 1}.`,
        );
      } else {
        seenStations.set(stationId, index);
      }
      const station = stationsById.get(stationId);
      if (!station) {
        setRowError(row.key, "stationId", "Station does not exist.");
      } else if (!station.active) {
        setRowError(
          row.key,
          "stationId",
          `Station ${station.code} is retired and cannot be used on a route.`,
        );
      }
    }

    const distanceRaw = row.distanceKm.trim();
    const distanceValid = isDecimalString(distanceRaw);
    if (!distanceValid) {
      setRowError(row.key, "distanceKm", DECIMAL_HINT);
    }
    const distanceMinor = distanceValid ? decimalToMinor(distanceRaw) : null;
    parsedDistances.push(distanceMinor);

    const arrivalRaw = row.arrivalOffsetMin.trim();
    const arrival = parseNonNegativeInt(arrivalRaw);
    if (arrival === null) {
      setRowError(
        row.key,
        "arrivalOffsetMin",
        "Enter whole minutes, 0 or more.",
      );
    }
    parsedArrivals.push(arrival);

    const departureRaw = row.departureOffsetMin.trim();
    const departure = parseNonNegativeInt(departureRaw);
    if (departure === null) {
      setRowError(
        row.key,
        "departureOffsetMin",
        "Enter whole minutes, 0 or more.",
      );
    }
    parsedDepartures.push(departure);

    if (arrival !== null && departure !== null && departure < arrival) {
      setRowError(
        row.key,
        "departureOffsetMin",
        "Departure can't be before arrival at the same stop.",
      );
    }

    if (index > 0) {
      const previousDistance = parsedDistances[index - 1];
      const previousArrival = parsedArrivals[index - 1];
      const previousDeparture = parsedDepartures[index - 1];
      if (
        distanceMinor !== null &&
        previousDistance !== null &&
        distanceMinor < previousDistance
      ) {
        setRowError(
          row.key,
          "distanceKm",
          "Distance must not decrease along the route.",
        );
      }
      if (
        departure !== null &&
        previousDeparture !== null &&
        departure < previousDeparture
      ) {
        setRowError(
          row.key,
          "departureOffsetMin",
          "Departure must not decrease along the route.",
        );
      }
      if (
        arrival !== null &&
        previousDeparture !== null &&
        arrival < previousDeparture
      ) {
        setRowError(
          row.key,
          "arrivalOffsetMin",
          "Arrival can't be before departure from the previous stop.",
        );
      }
      if (
        arrival !== null &&
        previousArrival !== null &&
        arrival < previousArrival
      ) {
        setRowError(
          row.key,
          "arrivalOffsetMin",
          "Arrival must not decrease along the route.",
        );
      }
    }
  });

  const first = stops[0];
  if (first && parsedDepartures[0] !== null && parsedDepartures[0] !== 0) {
    setRowError(
      first.key,
      "departureOffsetMin",
      "The first stop's departure must be 0.",
    );
  }

  const lastIndex = stops.length - 1;
  const last = stops[lastIndex];
  if (
    last &&
    parsedArrivals[lastIndex] !== null &&
    parsedDepartures[lastIndex] !== null &&
    parsedArrivals[lastIndex] !== parsedDepartures[lastIndex]
  ) {
    setRowError(
      last.key,
      "departureOffsetMin",
      "The last stop's arrival and departure must match.",
    );
  }

  return errors;
}

function hasAnyRowError(errors: RouteFormErrors): boolean {
  return Object.values(errors.rows).some(
    (rowErrors) => Object.keys(rowErrors).length > 0,
  );
}

function focusFirstRouteError(
  errors: RouteFormErrors,
  stops: StopRow[],
): void {
  if (errors.name) {
    document.getElementById("route-name")?.focus();
    return;
  }
  for (let index = 0; index < stops.length; index += 1) {
    const rowErrors = errors.rows[stops[index].key];
    if (!rowErrors) continue;
    const field = rowErrors.stationId
      ? "station"
      : rowErrors.distanceKm
        ? "distance"
        : rowErrors.arrivalOffsetMin
          ? "arrival"
          : rowErrors.departureOffsetMin
            ? "departure"
            : null;
    if (field) {
      document.getElementById(`route-stop-${index}-${field}`)?.focus();
      return;
    }
  }
}

function toStopInputs(stops: StopRow[]): RouteStopInput[] {
  return stops.map((row, index) => ({
    stationId: row.stationId,
    sequence: index,
    distanceKm: row.distanceKm.trim(),
    arrivalOffsetMin: Number(row.arrivalOffsetMin.trim()),
    departureOffsetMin: Number(row.departureOffsetMin.trim()),
  }));
}

function stopsDifferFromRoute(stops: StopRow[], route: Route): boolean {
  if (stops.length !== route.stops.length) return true;
  return stops.some((row, index) => {
    const original = route.stops[index];
    return (
      row.stationId !== original.stationId ||
      row.distanceKm.trim() !== original.distanceKm ||
      Number(row.arrivalOffsetMin.trim()) !== original.arrivalOffsetMin ||
      Number(row.departureOffsetMin.trim()) !== original.departureOffsetMin
    );
  });
}

function formatMinutesTotal(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes} min`;
  return `${hours} h ${String(minutes).padStart(2, "0")} min`;
}

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------

interface RouteEditorDialogProps {
  mode: "create" | "edit";
  route?: Route;
  onClose: () => void;
  onSaved: (route: Route, mode: "create" | "edit") => void;
  onReload: () => void;
}

export function RouteEditorDialog({
  mode,
  route,
  onClose,
  onSaved,
  onReload,
}: RouteEditorDialogProps) {
  const isEdit = mode === "edit" && route !== undefined;

  const [stations, setStations] = useState<AdminStation[] | null>(null);
  const [stationsError, setStationsError] = useState<string | null>(null);
  const [stationsReloadKey, setStationsReloadKey] = useState(0);

  const [name, setName] = useState(route?.name ?? "");
  const [active, setActive] = useState(route?.active ?? true);
  const [stops, setStops] = useState<StopRow[]>(() =>
    route ? rowsFromRoute(route) : createInitialRows(),
  );
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [stopsError, setStopsError] = useState<string | undefined>(undefined);
  const [rowErrors, setRowErrors] = useState<Record<string, RowErrors>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [stopsLocked, setStopsLocked] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setStationsError(null);
    listAllAdminStations(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        setStations(items);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setStationsError(
          describeApiError(cause, "We couldn't load the station list."),
        );
      });
    return () => controller.abort();
  }, [stationsReloadKey]);

  const stationsById = useMemo(() => {
    const map = new Map<string, AdminStation>();
    for (const station of stations ?? []) map.set(station.id, station);
    return map;
  }, [stations]);

  const activeStationCount = useMemo(
    () => (stations ?? []).filter((station) => station.active).length,
    [stations],
  );

  const stopCount = stops.length;
  const pairCount = (stopCount * (stopCount - 1)) / 2;
  const lastDistanceRaw = stops[stopCount - 1]?.distanceKm.trim() ?? "";
  const totalDistance = isDecimalString(lastDistanceRaw)
    ? lastDistanceRaw
    : null;
  const lastDeparture = parseNonNegativeInt(
    stops[stopCount - 1]?.departureOffsetMin ?? "",
  );

  function updateStop(key: string, patch: Partial<StopRow>) {
    setStops((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
    setRowErrors((current) => {
      const rowErrors = current[key];
      if (!rowErrors) return current;
      const nextRow: RowErrors = { ...rowErrors };
      for (const field of Object.keys(patch) as Array<keyof RowErrors>) {
        delete nextRow[field];
      }
      if (Object.keys(nextRow).length === 0) {
        const next = { ...current };
        delete next[key];
        return next;
      }
      return { ...current, [key]: nextRow };
    });
    setStopsError(undefined);
    setGeneralError(null);
    setStopsLocked(false);
  }

  function addStop() {
    if (stops.length >= 200) return;
    setStops((current) => [
      ...current,
      {
        key: nextStopKey(),
        stationId: "",
        distanceKm: "",
        arrivalOffsetMin: "",
        departureOffsetMin: "",
      },
    ]);
  }

  function removeStop(key: string) {
    if (stops.length <= 2) return;
    setStops((current) => current.filter((row) => row.key !== key));
    setRowErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function moveStop(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= stops.length) return;
    setStops((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setRowErrors({});
    setStopsError(undefined);
    setStopsLocked(false);
  }

  function revertStopChanges() {
    if (!route) return;
    setStops(rowsFromRoute(route));
    setRowErrors({});
    setStopsError(undefined);
    setStopsLocked(false);
    setGeneralError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const trimmedName = name.trim();
    let nextNameError: string | undefined;
    if (trimmedName.length === 0) {
      nextNameError = "Enter the route name.";
    } else if (trimmedName.length > 120) {
      nextNameError = "Keep the route name to 120 characters or fewer.";
    }

    const stopsChanged = isEdit && route ? stopsDifferFromRoute(stops, route) : true;
    let nextErrors: RouteFormErrors = { rows: {} };
    if (stopsChanged) {
      nextErrors = validateRouteForm({ name, stops }, stationsById);
    } else if (nextNameError) {
      nextErrors.name = nextNameError;
    }

    setNameError(nextNameError ?? undefined);
    setStopsError(nextErrors.stops);
    setRowErrors(nextErrors.rows);
    setGeneralError(null);
    setStopsLocked(false);
    setConflict(false);

    const stopValidationFailed =
      stopsChanged && (Boolean(nextErrors.stops) || hasAnyRowError(nextErrors));
    if (nextNameError || stopValidationFailed) {
      focusFirstRouteError(nextErrors, stops);
      return;
    }

    if (!isEdit && (!stations || stations.length === 0)) {
      setGeneralError("Load the station list before saving a route.");
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit && route) {
        const payload: UpdateRouteInput = {
          name: trimmedName,
          active,
        };
        if (stopsChanged) payload.stops = toStopInputs(stops);
        const updated = await updateRoute(route.id, payload, route.version);
        onSaved(updated, "edit");
      } else {
        const payload: CreateRouteInput = {
          name: trimmedName,
          stops: toStopInputs(stops),
          active,
        };
        const created = await createRoute(payload);
        onSaved(created, "create");
      }
    } catch (cause: unknown) {
      if (cause instanceof ApiError) {
        if (cause.code === "VERSION_CONFLICT") {
          setConflict(true);
          setGeneralError(
            "This route was changed by someone else since you opened it. Reload the list and open it again to see the latest version.",
          );
          return;
        }
        if (cause.code === "ROUTE_IN_USE") {
          setStopsLocked(true);
          setGeneralError(cause.message);
          return;
        }
        if (cause.code === "VALIDATION_ERROR") {
          let mappedName: string | undefined;
          let mappedStops: string | undefined;
          let mappedGeneral: string | undefined;
          const mappedRows: Record<string, RowErrors> = {};
          let mappedAny = false;

          for (const detail of cause.details) {
            if (detail.path === "name") {
              mappedName = mappedName ?? detail.message;
              mappedAny = true;
              continue;
            }
            if (detail.path === "stops") {
              mappedStops = mappedStops ?? detail.message;
              mappedAny = true;
              continue;
            }
            if (detail.path === "active") {
              mappedGeneral = mappedGeneral ?? detail.message;
              mappedAny = true;
              continue;
            }
            const match = /^stops\.(\d+)\.(.+)$/.exec(detail.path ?? "");
            if (!match) continue;
            const rowIndex = Number(match[1]);
            const row = stops[rowIndex];
            const field = match[2];
            if (
              !row ||
              typeof field !== "string" ||
              (field !== "stationId" &&
                field !== "distanceKm" &&
                field !== "arrivalOffsetMin" &&
                field !== "departureOffsetMin")
            ) {
              mappedStops = mappedStops ?? detail.message;
              mappedAny = true;
              continue;
            }
            const existing = mappedRows[row.key] ?? {};
            if (!existing[field]) existing[field] = detail.message;
            mappedRows[row.key] = existing;
            mappedAny = true;
          }

          if (mappedAny) {
            const serverErrors: RouteFormErrors = {
              name: mappedName,
              stops: mappedStops,
              rows: mappedRows,
            };
            setNameError(mappedName);
            setStopsError(mappedStops);
            setRowErrors(mappedRows);
            setGeneralError(mappedGeneral ?? null);
            focusFirstRouteError(serverErrors, stops);
            return;
          }
        }
        setGeneralError(cause.message || "We couldn't save the route.");
      } else {
        setGeneralError("We couldn't save the route. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const stationsReady = stations !== null;
  const flowStations = stops.map((row) => {
    const station = stationsById.get(row.stationId);
    return station
      ? station.code
      : row.stationId
        ? "…"
        : "—";
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? `Edit route ${route.name}` : "New route"}
      description={
        isEdit
          ? "Stops are sent in order with sequence numbers 0, 1, 2… The server derives every station pair and the total distance."
          : "Add at least two active stations in travel order. The server derives every station pair and the total distance."
      }
      size="2xl"
      closeDisabled={submitting}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-lg"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="route-form"
            disabled={submitting || !stationsReady}
            title={
              stationsReady
                ? undefined
                : "Waiting for the station list to load."
            }
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
          >
            {submitting ? <ButtonSpinner /> : null}
            {submitting
              ? "Saving…"
              : isEdit
                ? "Save changes"
                : "Create route"}
          </Button>
        </>
      }
    >
      <form id="route-form" noValidate onSubmit={handleSubmit} className="space-y-5">
        {conflict ? (
          <InlineAlert
            tone="warning"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg"
                onClick={onReload}
              >
                Reload list
              </Button>
            }
          >
            {generalError}
          </InlineAlert>
        ) : stopsLocked ? (
          <InlineAlert
            tone="warning"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg"
                onClick={revertStopChanges}
              >
                Revert stop changes
              </Button>
            }
          >
            <span className="block">{generalError}</span>
            <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
              You can still rename the route or change its status. Revert the
              stop edits to save only those changes, or create a new route for
              the different stop sequence.
            </span>
          </InlineAlert>
        ) : generalError ? (
          <InlineAlert tone="error">{generalError}</InlineAlert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <Field
            id="route-name"
            label="Route name"
            error={nameError}
            hint="For example “Subarna Express — Dhaka to Sylhet”."
          >
            <Input
              id="route-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameError(undefined);
                setGeneralError(null);
              }}
              maxLength={120}
              autoComplete="off"
              placeholder="Dhaka to Sylhet"
              disabled={submitting}
              data-autofocus="true"
              aria-invalid={nameError ? true : undefined}
              aria-describedby={
                nameError ? "route-name-error" : "route-name-hint"
              }
            />
          </Field>

          <label className="flex cursor-pointer items-start gap-3 self-end rounded-xl border border-border bg-background/60 px-3.5 py-2.5">
            <input
              type="checkbox"
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
              disabled={submitting}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">
                Active route
              </span>
              <span className="block text-xs leading-relaxed text-muted-foreground">
                Retired routes stay on existing schedules but cannot be used
                for new ones.
              </span>
            </span>
          </label>
        </div>

        <section aria-labelledby="route-stops-heading">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h3
                id="route-stops-heading"
                className="font-heading text-2xl leading-tight tracking-tight text-foreground"
              >
                Stops in travel order
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Distance is cumulative from the origin in kilometres with two
                decimals. Arrival and departure are whole minutes from the
                first departure. The first departure and last arrival must
                both be 0-based.
              </p>
            </div>
            <div className="shrink-0 rounded-xl border border-border bg-secondary/50 px-3.5 py-2 text-xs leading-relaxed">
              <p className="font-mono text-foreground">
                {stopCount} stop{stopCount === 1 ? "" : "s"} ·{" "}
                {pairCount} pair{pairCount === 1 ? "" : "s"} ·{" "}
                {totalDistance ? `${totalDistance} km` : "— km"}
              </p>
              <p className="mt-0.5 font-mono text-[0.7rem] text-muted-foreground">
                {lastDeparture !== null
                  ? `Journey time ${formatMinutesTotal(lastDeparture)} (${lastDeparture} min)`
                  : "Journey time —"}
              </p>
            </div>
          </div>

          {stationsError ? (
            <InlineAlert
              tone="error"
              className="mt-4"
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-lg"
                  onClick={() => setStationsReloadKey((key) => key + 1)}
                >
                  Retry stations
                </Button>
              }
            >
              {stationsError} Stops can&apos;t be edited until the station list
              loads.
            </InlineAlert>
          ) : null}

          {!stationsReady && !stationsError ? (
            <div
              aria-busy="true"
              className="mt-4 rounded-xl border border-border bg-background/50 p-4"
            >
              <p role="status" className="text-sm text-muted-foreground">
                Loading stations for the stop picker…
              </p>
              <div
                aria-hidden
                className="mt-3 animate-pulse space-y-2 motion-reduce:animate-none"
              >
                <span className="block h-10 w-full rounded-lg bg-muted" />
                <span className="block h-10 w-full rounded-lg bg-muted" />
              </div>
            </div>
          ) : null}

          {stationsReady && activeStationCount < 2 ? (
            <InlineAlert tone="warning" className="mt-4">
              <span className="font-semibold">
                A route needs at least two active stations.
              </span>{" "}
              There {activeStationCount === 1 ? "is" : "are"} currently{" "}
              {activeStationCount} active station
              {activeStationCount === 1 ? "" : "s"}. Create or reactivate
              stations first in the{" "}
              <Link
                href="/admin/stations"
                className="font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                Stations list
              </Link>
              .
            </InlineAlert>
          ) : null}

          {stopsError ? (
            <InlineAlert tone="error" className="mt-4">
              {stopsError}
            </InlineAlert>
          ) : null}

          <ol className="mt-4 space-y-3">
            {stops.map((row, index) => {
              const errors = rowErrors[row.key] ?? {};
              const isFirst = index === 0;
              const isLast = index === stops.length - 1;
              const usedStationIds = new Set(
                stops
                  .filter((other) => other.key !== row.key)
                  .map((other) => other.stationId)
                  .filter((id) => id.length > 0),
              );
              const station = stationsById.get(row.stationId);
              const selectedMissing =
                row.stationId.length > 0 &&
                stationsReady &&
                !station &&
                !usedStationIds.has(row.stationId);
              const stopRole = isFirst
                ? "Origin"
                : isLast
                  ? "Terminus"
                  : `Stop ${index + 1}`;

              return (
                <li
                  key={row.key}
                  className="rounded-xl border border-border bg-background/50 p-3.5"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="mt-6 hidden shrink-0 text-muted-foreground sm:block">
                      <GripVertical aria-hidden className="size-4" />
                    </span>
                    <span
                      aria-hidden
                      className="mt-7 grid size-7 shrink-0 place-items-center rounded-full bg-secondary font-mono text-xs font-semibold text-secondary-foreground"
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <Label htmlFor={`route-stop-${index}-station`}>
                          {stopRole} station
                        </Label>
                        <span className="font-mono text-[0.7rem] text-muted-foreground">
                          sequence {index}
                        </span>
                      </div>
                      <Select
                        id={`route-stop-${index}-station`}
                        value={row.stationId}
                        onChange={(event) =>
                          updateStop(row.key, {
                            stationId: event.target.value,
                          })
                        }
                        disabled={submitting || !stationsReady}
                        aria-invalid={errors.stationId ? true : undefined}
                        aria-describedby={
                          errors.stationId
                            ? `route-stop-${index}-station-error`
                            : undefined
                        }
                      >
                        <option value="">Select station…</option>
                        {selectedMissing ? (
                          <option value={row.stationId}>
                            Unknown station ({row.stationId})
                          </option>
                        ) : null}
                        {(stations ?? []).map((option) => {
                          const usedElsewhere = usedStationIds.has(option.id);
                          const unavailable =
                            !option.active || usedElsewhere;
                          return (
                            <option
                              key={option.id}
                              value={option.id}
                              disabled={
                                unavailable && option.id !== row.stationId
                              }
                            >
                              {option.code} — {option.name} · {option.city}
                              {!option.active ? " (retired)" : ""}
                              {usedElsewhere ? " (already on route)" : ""}
                            </option>
                          );
                        })}
                      </Select>
                      {errors.stationId ? (
                        <p
                          id={`route-stop-${index}-station-error`}
                          role="alert"
                          className="mt-1.5 text-sm text-destructive"
                        >
                          {errors.stationId}
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-5 flex shrink-0 items-center gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="rounded-lg text-muted-foreground"
                        disabled={submitting || isFirst}
                        onClick={() => moveStop(index, -1)}
                        aria-label={`Move ${stopRole.toLowerCase()} stop up`}
                        title="Move up"
                      >
                        <ArrowUp aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="rounded-lg text-muted-foreground"
                        disabled={submitting || isLast}
                        onClick={() => moveStop(index, 1)}
                        aria-label={`Move ${stopRole.toLowerCase()} stop down`}
                        title="Move down"
                      >
                        <ArrowDown aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={submitting || stops.length <= 2}
                        onClick={() => removeStop(row.key)}
                        aria-label={`Remove ${stopRole.toLowerCase()} stop`}
                        title={
                          stops.length <= 2
                            ? "A route needs at least two stops."
                            : "Remove stop"
                        }
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-3 sm:pl-[4.375rem]">
                    <Field
                      id={`route-stop-${index}-distance`}
                      label="Distance (km)"
                      error={errors.distanceKm}
                    >
                      <Input
                        id={`route-stop-${index}-distance`}
                        value={row.distanceKm}
                        onChange={(event) =>
                          updateStop(row.key, {
                            distanceKm: event.target.value,
                          })
                        }
                        inputMode="decimal"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="0.00"
                        disabled={submitting}
                        aria-invalid={errors.distanceKm ? true : undefined}
                        aria-describedby={
                          errors.distanceKm
                            ? `route-stop-${index}-distance-error`
                            : undefined
                        }
                        className="font-mono"
                      />
                    </Field>
                    <Field
                      id={`route-stop-${index}-arrival`}
                      label="Arrives (min)"
                      error={errors.arrivalOffsetMin}
                    >
                      <Input
                        id={`route-stop-${index}-arrival`}
                        value={row.arrivalOffsetMin}
                        onChange={(event) =>
                          updateStop(row.key, {
                            arrivalOffsetMin: event.target.value,
                          })
                        }
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="0"
                        disabled={submitting}
                        aria-invalid={
                          errors.arrivalOffsetMin ? true : undefined
                        }
                        aria-describedby={
                          errors.arrivalOffsetMin
                            ? `route-stop-${index}-arrival-error`
                            : undefined
                        }
                        className="font-mono"
                      />
                    </Field>
                    <Field
                      id={`route-stop-${index}-departure`}
                      label="Departs (min)"
                      error={errors.departureOffsetMin}
                    >
                      <Input
                        id={`route-stop-${index}-departure`}
                        value={row.departureOffsetMin}
                        onChange={(event) =>
                          updateStop(row.key, {
                            departureOffsetMin: event.target.value,
                          })
                        }
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="0"
                        disabled={submitting}
                        aria-invalid={
                          errors.departureOffsetMin ? true : undefined
                        }
                        aria-describedby={
                          errors.departureOffsetMin
                            ? `route-stop-${index}-departure-error`
                            : undefined
                        }
                        className="font-mono"
                      />
                    </Field>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button
              type="button"
              variant="outline"
              className="h-10 self-start rounded-lg"
              onClick={addStop}
              disabled={submitting || stops.length >= 200}
            >
              <Plus aria-hidden />
              Add stop
            </Button>
            <p className="font-mono text-xs text-muted-foreground">
              {flowStations.join(" → ")}
            </p>
          </div>
        </section>
      </form>
    </Modal>
  );
}
