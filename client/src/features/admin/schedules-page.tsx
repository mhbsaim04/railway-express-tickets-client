"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Ban,
  CalendarDays,
  Pencil,
  Plus,
  Rocket,
  Wrench,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/services/api-client";
import {
  listAdminRoutes,
  listAdminTrains,
} from "@/services/catalog.service";
import {
  cancelSchedule,
  createSchedule,
  listAdminSchedules,
  publishSchedule,
  repairSchedule,
  updateSchedule,
} from "@/services/schedule.service";
import type { PageResult, Route, Train } from "@/types/catalog";
import { SEAT_CLASSES, SEAT_CLASS_LABELS } from "@/types/catalog";
import type {
  AdminSchedule,
  FareByClass,
  ScheduleStatus,
} from "@/types/schedule";
import { decimalToPaisa, formatFare } from "@/features/search/format";
import { cn } from "@/lib/utils";
import {
  ADMIN_PRIMARY_BUTTON,
  AdminPageHeader,
  ButtonSpinner,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  InlineAlert,
  Modal,
  SearchInput,
  Select,
  TableToolbar,
  ToastStack,
  describeApiError,
  formatDateTime,
  useDebouncedValue,
  useToast,
  type DataTableColumn,
} from "./ui";

const PAGE_SIZE = 10;

type StatusFilter = "all" | ScheduleStatus;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** ISO instant -> value for <input type="datetime-local"> in browser time. */
function toLocalInputValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Dhaka calendar date (YYYY-MM-DD) of a datetime-local browser value. */
function dhakaDateOfLocalInput(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function todayDhaka(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function tomorrowDhaka(): string {
  const [y, m, d] = todayDhaka().split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

const FARE_PATTERN = /^(0|[1-9]\d*)\.\d{2}$/;

function fareError(value: string): string | undefined {
  if (!FARE_PATTERN.test(value.trim())) {
    return "Use a decimal amount, for example 300.00.";
  }
  if (decimalToPaisa(value.trim()) <= BigInt(0)) return "Fare must be above 0.00.";
  return undefined;
}

async function loadAllTrains(signal?: AbortSignal): Promise<Train[]> {
  const collected: Train[] = [];
  let page = 1;
  for (let guard = 0; guard < 20; guard += 1) {
    const result: PageResult<Train> = await listAdminTrains(
      { page, limit: 100, active: true },
      signal,
    );
    collected.push(...result.items);
    if (!result.meta.hasNext) break;
    page += 1;
  }
  return collected;
}

async function loadAllRoutes(signal?: AbortSignal): Promise<Route[]> {
  const collected: Route[] = [];
  let page = 1;
  for (let guard = 0; guard < 20; guard += 1) {
    const result: PageResult<Route> = await listAdminRoutes(
      { page, limit: 100, active: true },
      signal,
    );
    collected.push(...result.items);
    if (!result.meta.hasNext) break;
    page += 1;
  }
  return collected;
}

function scheduleStatusBadge(status: ScheduleStatus) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset capitalize",
        status === "scheduled" && "bg-primary/10 text-primary ring-primary/20",
        status === "cancelled" && "bg-destructive/10 text-destructive ring-destructive/25",
        status === "completed" && "bg-muted text-muted-foreground ring-border",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          status === "scheduled" && "bg-primary",
          status === "cancelled" && "bg-destructive",
          status === "completed" && "bg-muted-foreground/70",
        )}
      />
      {status}
    </span>
  );
}

interface FareErrors {
  general?: string;
  sleeper?: string;
  ac?: string;
  business?: string;
}

interface ScheduleFormErrors {
  trainId?: string;
  routeId?: string;
  date?: string;
  departureTime?: string;
  arrivalTime?: string;
  fares?: FareErrors;
}

interface ScheduleFormDialogProps {
  mode: "create" | "edit";
  schedule?: AdminSchedule;
  trains: Train[];
  routes: Route[];
  optionsLoading: boolean;
  onClose: () => void;
  onSaved: (schedule: AdminSchedule, mode: "create" | "edit") => void;
  onReload: () => void;
}

function ScheduleFormDialog({
  mode,
  schedule,
  trains,
  routes,
  optionsLoading,
  onClose,
  onSaved,
  onReload,
}: ScheduleFormDialogProps) {
  const isEdit = mode === "edit" && schedule !== undefined;
  const [trainId, setTrainId] = useState(schedule?.train.id ?? "");
  const [routeId, setRouteId] = useState(schedule?.route.id ?? "");
  const [date, setDate] = useState(schedule?.date ?? tomorrowDhaka());
  const [departureLocal, setDepartureLocal] = useState(
    schedule ? toLocalInputValue(schedule.departureTime) : "",
  );
  const [arrivalLocal, setArrivalLocal] = useState(
    schedule ? toLocalInputValue(schedule.arrivalTime) : "",
  );
  const [status, setStatus] = useState<ScheduleStatus>(
    schedule?.status ?? "scheduled",
  );
  const [fares, setFares] = useState<FareByClass>(
    schedule?.fareByClass ?? { general: "300.00", sleeper: "500.00", ac: "800.00", business: "1200.00" },
  );
  const [fieldErrors, setFieldErrors] = useState<ScheduleFormErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const selectedRoute = routes.find((route) => route.id === routeId);
  const routeDurationMin = selectedRoute
    ? (selectedRoute.stops[selectedRoute.stops.length - 1]?.arrivalOffsetMin ?? 0)
    : 0;

  function setFare(seatClass: keyof FareByClass, value: string) {
    setFares((current) => ({ ...current, [seatClass]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const errors: ScheduleFormErrors = {};
    const fareErrors: FareErrors = {};
    for (const seatClass of SEAT_CLASSES) {
      const message = fareError(fares[seatClass]);
      if (message) fareErrors[seatClass] = message;
    }
    if (Object.keys(fareErrors).length > 0) errors.fares = fareErrors;

    const departureDate = departureLocal ? new Date(departureLocal) : null;
    if (!isEdit) {
      if (!trainId) errors.trainId = "Choose a train.";
      if (!routeId) errors.routeId = "Choose a route.";
      if (!date) errors.date = "Choose the service date.";
      else if (date < todayDhaka()) errors.date = "Choose today or a future date.";
    }
    if (!departureLocal || !departureDate || Number.isNaN(departureDate.getTime())) {
      errors.departureTime = "Choose the departure date and time.";
    } else {
      if (departureDate.getTime() <= Date.now()) {
        errors.departureTime = "Departure must be in the future.";
      }
      if (!isEdit && date && dhakaDateOfLocalInput(departureLocal) !== date) {
        errors.date = "Service date must match the Dhaka date of departure.";
      }
    }
    if (isEdit && arrivalLocal) {
      const arrivalDate = new Date(arrivalLocal);
      if (Number.isNaN(arrivalDate.getTime())) {
        errors.arrivalTime = "Choose a valid arrival time, or clear it to derive from the route.";
      } else if (departureDate && arrivalDate.getTime() <= departureDate.getTime()) {
        errors.arrivalTime = "Arrival must be after departure.";
      }
    }

    setFieldErrors(errors);
    setGeneralError(null);
    setLocked(false);
    setConflict(false);

    if (Object.keys(errors).length > 0) {
      const firstId = errors.trainId
        ? "schedule-train"
        : errors.routeId
          ? "schedule-route"
          : errors.date
            ? "schedule-date"
            : errors.departureTime
              ? "schedule-departure"
              : errors.arrivalTime
                ? "schedule-arrival"
                : "fare-general";
      document.getElementById(firstId)?.focus();
      return;
    }

    const departureIso = departureDate!.toISOString();
    setSubmitting(true);
    try {
      if (isEdit && schedule) {
        const input: Parameters<typeof updateSchedule>[1] = {};
        if (departureIso !== schedule.departureTime) input.departureTime = departureIso;
        if (arrivalLocal) {
          const arrivalIso = new Date(arrivalLocal).toISOString();
          if (arrivalIso !== schedule.arrivalTime) input.arrivalTime = arrivalIso;
        }
        const faresChanged = SEAT_CLASSES.some((seatClass) => fares[seatClass] !== schedule.fareByClass[seatClass]);
        if (faresChanged) input.fareByClass = fares;
        if (status !== schedule.status) input.status = status;
        if (Object.keys(input).length === 0) {
          setGeneralError("Change at least one field before saving.");
          return;
        }
        // When only the departure moves, the server re-derives arrival from
        // the route unless an explicit arrival was changed above.
        const updated = await updateSchedule(schedule.id, input, schedule.version);
        onSaved(updated, "edit");
      } else {
        const created = await createSchedule({
          trainId,
          routeId,
          date,
          departureTime: departureIso,
          fareByClass: fares,
        });
        onSaved(created, "create");
      }
    } catch (cause: unknown) {
      if (cause instanceof ApiError) {
        if (cause.code === "VERSION_CONFLICT") {
          setConflict(true);
          setGeneralError(
            "This schedule was changed by someone else since you opened it. Reload the list and open it again.",
          );
          return;
        }
        if (cause.code === "SCHEDULE_LOCKED") {
          setLocked(true);
          setGeneralError(cause.message);
          return;
        }
        if (cause.code === "CONFLICT") {
          setFieldErrors({
            departureTime:
              cause.details[0]?.message ??
              "This train already runs during that window.",
          });
          return;
        }
        if (cause.code === "VALIDATION_ERROR") {
          const mapped: ScheduleFormErrors = {};
          const mappedFares: FareErrors = {};
          for (const detail of cause.details) {
            const path = detail.path ?? "";
            if (path === "trainId" || path === "routeId" || path === "date" ||
              path === "departureTime" || path === "arrivalTime") {
              mapped[path] = detail.message;
            } else if (path.startsWith("fareByClass.")) {
              const seatClass = path.slice("fareByClass.".length) as keyof FareByClass;
              if (SEAT_CLASSES.includes(seatClass)) mappedFares[seatClass] = detail.message;
            }
          }
          if (Object.keys(mappedFares).length > 0) mapped.fares = mappedFares;
          if (Object.keys(mapped).length > 0) {
            setFieldErrors(mapped);
            return;
          }
        }
        setGeneralError(cause.message || "We couldn't save the schedule.");
      } else {
        setGeneralError("We couldn't save the schedule. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const isCancelled = schedule?.status === "cancelled";

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? "Edit schedule" : "New schedule"}
      description={
        isEdit
          ? "Departure, arrival, fares, and status. Arrival re-derives from the route when only departure moves."
          : "Seeds seat inventory for every seat on the train's active coaches in the same step."
      }
      size="lg"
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
            form="schedule-form"
            disabled={submitting || isCancelled}
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
          >
            {submitting ? <ButtonSpinner /> : null}
            {isEdit ? "Save changes" : "Create schedule"}
          </Button>
        </>
      }
    >
      <form id="schedule-form" noValidate onSubmit={handleSubmit} className="space-y-4">
        {generalError ? <InlineAlert tone={locked || conflict ? "warning" : "error"}>{generalError}</InlineAlert> : null}
        {conflict ? (
          <InlineAlert
            tone="warning"
            action={
              <Button
                type="button"
                variant="outline"
                className="h-8 rounded-lg"
                onClick={() => {
                  onReload();
                  onClose();
                }}
              >
                Reload list
              </Button>
            }
          >
            Another admin saved a newer version of this schedule.
          </InlineAlert>
        ) : null}
        {isCancelled ? (
          <InlineAlert tone="warning">
            This schedule is cancelled and locked. Publish cancelled schedules are read-only;
            create a new schedule instead.
          </InlineAlert>
        ) : null}

        {!isEdit ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="schedule-train" label="Train" error={fieldErrors.trainId}>
              <Select
                id="schedule-train"
                value={trainId}
                disabled={optionsLoading}
                onChange={(event) => setTrainId(event.target.value)}
                aria-invalid={fieldErrors.trainId ? true : undefined}
              >
                <option value="">{optionsLoading ? "Loading trains…" : "Select a train"}</option>
                {trains.map((train) => (
                  <option key={train.id} value={train.id}>
                    {train.number} — {train.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="schedule-route" label="Route" error={fieldErrors.routeId}>
              <Select
                id="schedule-route"
                value={routeId}
                disabled={optionsLoading}
                onChange={(event) => setRouteId(event.target.value)}
                aria-invalid={fieldErrors.routeId ? true : undefined}
              >
                <option value="">{optionsLoading ? "Loading routes…" : "Select a route"}</option>
                {routes.map((route) => (
                  <option key={route.id} value={route.id}>
                    {route.name} ({route.stops.length} stops)
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : (
          <p className="rounded-xl bg-secondary/60 px-4 py-3 text-sm text-foreground">
            <span className="font-semibold">{schedule.train.number} — {schedule.train.name}</span>
            <span className="text-muted-foreground"> · {schedule.route.name} · Service date {schedule.date}</span>
          </p>
        )}

        {selectedRoute && !isEdit ? (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {selectedRoute.stops.map((stop) => stop.station?.code ?? "?").join(" → ")} ·{" "}
            {routeDurationMin} min end to end · arrival is derived from the route.
          </p>
        ) : null}

        <div className={cn("grid gap-4", !isEdit && "sm:grid-cols-2")}>
          {!isEdit ? (
            <Field id="schedule-date" label="Service date" error={fieldErrors.date}>
              <Input
                id="schedule-date"
                type="date"
                value={date}
                min={todayDhaka()}
                onChange={(event) => setDate(event.target.value)}
                aria-invalid={fieldErrors.date ? true : undefined}
                className="h-11 [color-scheme:light]"
              />
            </Field>
          ) : null}
          <Field id="schedule-departure" label="Departure" error={fieldErrors.departureTime} hint={isEdit ? undefined : "Origin departure, Dhaka time."}>
            <Input
              id="schedule-departure"
              type="datetime-local"
              value={departureLocal}
              disabled={isCancelled}
              onChange={(event) => setDepartureLocal(event.target.value)}
              aria-invalid={fieldErrors.departureTime ? true : undefined}
              className="h-11 [color-scheme:light]"
            />
          </Field>
          {isEdit ? (
            <Field id="schedule-arrival" label="Arrival" optional error={fieldErrors.arrivalTime} hint="Clear to re-derive from the route when departure moves.">
              <Input
                id="schedule-arrival"
                type="datetime-local"
                value={arrivalLocal}
                disabled={isCancelled}
                onChange={(event) => setArrivalLocal(event.target.value)}
                aria-invalid={fieldErrors.arrivalTime ? true : undefined}
                className="h-11 [color-scheme:light]"
              />
            </Field>
          ) : null}
          {isEdit ? (
            <Field id="schedule-status" label="Status" hint="Cancelling lives in the row action, with a reason.">
              <Select id="schedule-status" value={status} disabled={isCancelled} onChange={(event) => setStatus(event.target.value as ScheduleStatus)}>
                <option value="scheduled">Scheduled</option>
                <option value="completed">Completed</option>
                {schedule?.status === "cancelled" ? <option value="cancelled">Cancelled</option> : null}
              </Select>
            </Field>
          ) : null}
        </div>

        <fieldset>
          <legend className="text-sm font-medium text-foreground">Fares by class (BDT per seat)</legend>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            {SEAT_CLASSES.map((seatClass) => (
              <Field
                key={seatClass}
                id={`fare-${seatClass}`}
                label={SEAT_CLASS_LABELS[seatClass]}
                error={fieldErrors.fares?.[seatClass]}
              >
                <Input
                  id={`fare-${seatClass}`}
                  inputMode="decimal"
                  value={fares[seatClass]}
                  disabled={isCancelled}
                  onChange={(event) => setFare(seatClass, event.target.value)}
                  aria-invalid={fieldErrors.fares?.[seatClass] ? true : undefined}
                  placeholder="0.00"
                  className="h-11 tabular-nums"
                />
              </Field>
            ))}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}

export function AdminSchedulesPage() {
  const { toasts, push, dismiss } = useToast();
  const [rows, setRows] = useState<AdminSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<{ total: number; totalPages: number; hasNext: boolean } | null>(null);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [dateFilter, setDateFilter] = useState("");

  const [trains, setTrains] = useState<Train[]>([]);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  const [dialog, setDialog] = useState<
    | { mode: "create" }
    | { mode: "edit"; schedule: AdminSchedule }
    | null
  >(null);
  const [cancelTarget, setCancelTarget] = useState<AdminSchedule | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [busyCancelling, setBusyCancelling] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedQuery, statusFilter, dateFilter]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listAdminSchedules(
      {
        page,
        limit: PAGE_SIZE,
        q: debouncedQuery.trim() || undefined,
        status: statusFilter === "all" ? undefined : statusFilter,
        date: dateFilter || undefined,
      },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setRows(result.items);
        setMeta({
          total: result.meta.total ?? result.items.length,
          totalPages: result.meta.totalPages ?? 1,
          hasNext: result.meta.hasNext ?? false,
        });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(describeApiError(cause, "We couldn't load schedules."));
        setRows([]);
        setMeta(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, debouncedQuery, statusFilter, dateFilter, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsLoading(true);
    Promise.all([loadAllTrains(controller.signal), loadAllRoutes(controller.signal)])
      .then(([trainList, routeList]) => {
        if (controller.signal.aborted) return;
        setTrains(trainList);
        setRoutes(routeList);
        setOptionsError(null);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setOptionsError(describeApiError(cause, "Couldn't load trains and routes for the create form."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setOptionsLoading(false);
      });
    return () => controller.abort();
  }, []);

  function reload() {
    setReloadKey((key) => key + 1);
  }

  async function handlePublish(schedule: AdminSchedule) {
    const actionKey = `publish-${schedule.id}`;
    setBusyAction(actionKey);
    try {
      const result = await publishSchedule(schedule.id);
      push({
        tone: "success",
        title: `Schedule published`,
        description: `${result.created} seat${result.created === 1 ? "" : "s"} seeded · ${result.seatsPresent}/${result.seatsExpected} inventory documents present.`,
      });
      reload();
    } catch (cause: unknown) {
      push({
        tone: "error",
        title: "Couldn't publish schedule",
        description: describeApiError(cause, "Please try again."),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRepair(schedule: AdminSchedule) {
    const actionKey = `repair-${schedule.id}`;
    setBusyAction(actionKey);
    try {
      const result = await repairSchedule(schedule.id);
      push({
        tone: result.created > 0 ? "success" : "info",
        title: result.created > 0 ? "Inventory repaired" : "Inventory already complete",
        description: `${result.created} missing document${result.created === 1 ? "" : "s"} created · ${result.seatsPresent}/${result.seatsExpected} present.`,
      });
      reload();
    } catch (cause: unknown) {
      push({
        tone: "error",
        title: "Couldn't repair inventory",
        description: describeApiError(cause, "Please try again."),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancelConfirm() {
    if (!cancelTarget || busyCancelling) return;
    const reason = cancelReason.trim();
    if (reason.length < 3) {
      setCancelError("Give a reason of at least 3 characters — it is stored with the audit log.");
      return;
    }
    setBusyCancelling(true);
    setCancelError(null);
    try {
      const result = await cancelSchedule(cancelTarget.id, reason);
      push({
        tone: "success",
        title: "Schedule cancelled",
        description: `${result.confirmedBookings + result.heldBookings} active booking${result.confirmedBookings + result.heldBookings === 1 ? "" : "s"} affected · ${result.refundsQueued} refund${result.refundsQueued === 1 ? "" : "s"} queued.`,
      });
      setCancelTarget(null);
      setCancelReason("");
      reload();
    } catch (cause: unknown) {
      if (cause instanceof ApiError && cause.code === "SCHEDULE_ALREADY_CANCELLED") {
        push({ tone: "info", title: "Already cancelled", description: "This schedule was cancelled just now." });
        setCancelTarget(null);
        setCancelReason("");
        reload();
        return;
      }
      setCancelError(describeApiError(cause, "We couldn't cancel this schedule."));
    } finally {
      setBusyCancelling(false);
    }
  }

  const columns: DataTableColumn<AdminSchedule>[] = [
    {
      key: "train",
      header: "Train",
      sortValue: (row) => `${row.train.number} ${row.train.name}`,
      render: (row) => (
        <span>
          <span className="block font-semibold text-foreground">
            {row.train.number} · {row.train.name}
          </span>
          <span className="block text-xs text-muted-foreground">{row.train.operator}</span>
        </span>
      ),
    },
    {
      key: "route",
      header: "Route",
      render: (row) => <span className="text-foreground/85">{row.route.name}</span>,
    },
    {
      key: "departure",
      header: "Departure → arrival",
      sortValue: (row) => row.departureTime,
      render: (row) => (
        <span>
          <span className="block font-medium text-foreground">{formatDateTime(row.departureTime)}</span>
          <span className="block text-xs text-muted-foreground">→ {formatDateTime(row.arrivalTime)}</span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => scheduleStatusBadge(row.status),
    },
    {
      key: "fares",
      header: "Fares",
      render: (row) => {
        const values = SEAT_CLASSES.map((seatClass) => row.fareByClass[seatClass]);
        const sorted = [...values].sort((a, b) => Number(a) - Number(b));
        const min = sorted[0] ?? "0.00";
        const max = sorted[sorted.length - 1] ?? min;
        return (
          <span className="whitespace-nowrap tabular-nums">
            {formatFare(min)}{min !== max ? ` – ${formatFare(max)}` : ""}
          </span>
        );
      },
    },
    {
      key: "inventory",
      header: "Seat inventory",
      render: (row) => {
        const expected = row.seatsExpected ?? 0;
        const present = row.seatsPresent ?? 0;
        const missing = Math.max(0, expected - present);
        return (
          <span className={cn("whitespace-nowrap", missing > 0 && "font-semibold text-amber-700 dark:text-amber-400")}>
            {present}/{expected}
            {missing > 0 ? (
              <span className="block text-xs font-medium">missing {missing} — repair</span>
            ) : null}
          </span>
        );
      },
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (row) => (
        <span className="flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 rounded-lg px-2.5"
            onClick={() => setDialog({ mode: "edit", schedule: row })}
            aria-label={`Edit schedule ${row.train.number} on ${row.date}`}
          >
            <Pencil aria-hidden />
            <span className="hidden xl:inline">Edit</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 rounded-lg px-2.5"
            disabled={row.status !== "scheduled" || busyAction === `publish-${row.id}`}
            onClick={() => void handlePublish(row)}
            aria-label={`Publish schedule ${row.train.number} on ${row.date}`}
            title="Publish (seed any missing seat inventory)"
          >
            {busyAction === `publish-${row.id}` ? <ButtonSpinner /> : <Rocket aria-hidden />}
            <span className="hidden xl:inline">Publish</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 rounded-lg px-2.5"
            disabled={row.status !== "scheduled" || busyAction === `repair-${row.id}`}
            onClick={() => void handleRepair(row)}
            aria-label={`Repair inventory for schedule ${row.train.number} on ${row.date}`}
            title="Repair missing seat inventory"
          >
            {busyAction === `repair-${row.id}` ? <ButtonSpinner /> : <Wrench aria-hidden />}
            <span className="hidden xl:inline">Repair</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 rounded-lg px-2.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
            disabled={row.status !== "scheduled"}
            onClick={() => {
              setCancelTarget(row);
              setCancelReason("");
              setCancelError(null);
            }}
            aria-label={`Cancel schedule ${row.train.number} on ${row.date}`}
          >
            <Ban aria-hidden />
            <span className="hidden xl:inline">Cancel</span>
          </Button>
        </span>
      ),
    },
  ];

  const filtersActive = Boolean(debouncedQuery.trim() || statusFilter !== "all" || dateFilter);

  return (
    <>
      <AdminPageHeader
        title="Schedules"
        crumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Schedules" },
        ]}
        description="Dated departures with per-class fares. Creating a schedule seeds one seat-inventory document per physical seat; publish and repair are idempotent."
        actions={
          <Button
            type="button"
            className={cn("h-10 rounded-lg", ADMIN_PRIMARY_BUTTON)}
            onClick={() => setDialog({ mode: "create" })}
          >
            <Plus aria-hidden />
            New schedule
          </Button>
        }
      />

      {optionsError ? (
        <div className="mb-4">
          <InlineAlert tone="warning">{optionsError} The create form may be incomplete.</InlineAlert>
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(18,26,22,0.03)]">
        <DataTable
          ariaLabel="Train schedules"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          loading={loading}
          error={error}
          onRetry={reload}
          initialSort={{ key: "departure", direction: "asc" }}
          toolbar={
            <TableToolbar
              actions={
                <span className="text-sm whitespace-nowrap text-muted-foreground" aria-live="polite">
                  {loading ? "Loading…" : `${meta?.total ?? rows.length} schedules`}
                </span>
              }
            >
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Search train number, name, or route…"
                label="Search schedules"
              />
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                wrapperClassName="sm:w-44"
                className="h-10"
              >
                <option value="all">All statuses</option>
                <option value="scheduled">Scheduled</option>
                <option value="cancelled">Cancelled</option>
                <option value="completed">Completed</option>
              </Select>
              <Input
                type="date"
                aria-label="Filter by service date"
                value={dateFilter}
                onChange={(event) => setDateFilter(event.target.value)}
                className="h-10 [color-scheme:light] sm:w-44"
              />
            </TableToolbar>
          }
          emptyState={
            filtersActive ? (
              <EmptyState
                icon={<CalendarDays aria-hidden className="size-5" />}
                title="No schedules match those filters"
                description="Try a different search, status, or date — or clear the filters to see every schedule."
                action={
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 rounded-lg"
                    onClick={() => {
                      setQuery("");
                      setStatusFilter("all");
                      setDateFilter("");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={<CalendarDays aria-hidden className="size-5" />}
                title="No schedules yet"
                description="Create the first dated departure — pick a train and route, set fares per class, and seat inventory seeds itself."
                action={
                  <Button
                    type="button"
                    className={cn("h-10 rounded-lg", ADMIN_PRIMARY_BUTTON)}
                    onClick={() => setDialog({ mode: "create" })}
                  >
                    <Plus aria-hidden />
                    New schedule
                  </Button>
                }
              />
            )
          }
          pagination={
            meta
              ? {
                  page,
                  limit: PAGE_SIZE,
                  total: meta.total,
                  totalPages: meta.totalPages,
                  hasNext: meta.hasNext,
                  onPageChange: setPage,
                }
              : null
          }
        />
      </div>

      {dialog ? (
        <ScheduleFormDialog
          mode={dialog.mode}
          schedule={dialog.mode === "edit" ? dialog.schedule : undefined}
          trains={trains}
          routes={routes}
          optionsLoading={optionsLoading}
          onClose={() => setDialog(null)}
          onReload={reload}
          onSaved={(saved, savedMode) => {
            push({
              tone: "success",
              title: savedMode === "create" ? "Schedule created" : "Schedule updated",
              description:
                savedMode === "create"
                  ? `${saved.inventorySeeded ?? saved.seatsPresent ?? 0} seat inventory documents seeded for ${saved.train.number} on ${saved.date}.`
                  : `${saved.train.number} on ${saved.date} is up to date.`,
            });
            setDialog(null);
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={cancelTarget !== null}
        onClose={() => {
          if (!busyCancelling) {
            setCancelTarget(null);
            setCancelReason("");
            setCancelError(null);
          }
        }}
        title="Cancel this schedule?"
        description={
          cancelTarget
            ? `${cancelTarget.train.number} · ${cancelTarget.train.name} on ${cancelTarget.date} will stop appearing in search and can no longer be booked.`
            : undefined
        }
        confirmLabel="Cancel schedule"
        destructive
        pending={busyCancelling}
        error={cancelError}
        onConfirm={() => void handleCancelConfirm()}
      >
        <label htmlFor="cancel-reason" className="block font-medium">
          Reason (required, audit-logged)
        </label>
        <textarea
          id="cancel-reason"
          data-autofocus
          value={cancelReason}
          onChange={(event) => setCancelReason(event.target.value)}
          rows={3}
          maxLength={500}
          placeholder="For example: Track maintenance between Dhaka and Chattogram"
          className="mt-1.5 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-sm outline-none focus-visible:border-ring focus-visible:ring-ring/25"
        />
        <p className="text-xs text-muted-foreground">
          Active bookings on this schedule will be cancelled and refunds queued by the
          cancellation worker.
        </p>
      </ConfirmDialog>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
