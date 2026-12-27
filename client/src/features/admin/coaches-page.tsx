"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Armchair,
  Eye,
  Pencil,
  Plus,
  Trash2,
  TrainFront,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/services/api-client";
import {
  createCoach,
  deleteCoach,
  getAdminCoach,
  getAdminTrain,
  listCoachSeats,
  listTrainCoaches,
  updateCoach,
} from "@/services/catalog.service";
import {
  SEAT_CLASSES,
  SEAT_CLASS_DESCRIPTIONS,
  SEAT_CLASS_LABELS,
  type Coach,
  type CreateCoachResult,
  type PageResult,
  type Seat,
  type SeatClass,
  type Train,
  type UpdateCoachInput,
} from "@/types/catalog";
import { cn } from "@/lib/utils";
import { CoachLayoutPreview, columnLetter } from "./coach-layout-preview";
import {
  ADMIN_PRIMARY_BUTTON,
  AdminPageHeader,
  ButtonSpinner,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorPanel,
  Field,
  InlineAlert,
  Modal,
  Select,
  StatusBadge,
  TableToolbar,
  ToastStack,
  describeApiError,
  formatDateTime,
  useToast,
  type DataTableColumn,
} from "./ui";

const PAGE_SIZE = 10;
const SEATS_PAGE_SIZE = 100;

type StatusFilter = "all" | "active" | "retired";

interface LayoutFieldErrors {
  seatCount?: string;
  rows?: string;
  columns?: string;
  aisleAfter?: string;
}

interface ParsedLayout {
  seatCount: number;
  rows: number;
  columns: number;
  aisleAfter: number;
}

function parseIntStrict(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Mirrors the server's layout rules: rows 1–120, columns 1–12, aisleAfter
 * between 1 and columns − 1, seatCount 1–120, and capacity at least seatCount.
 */
function validateLayoutFields(values: {
  seatCount: string;
  rows: string;
  columns: string;
  aisleAfter: string;
}): { errors: LayoutFieldErrors; parsed: ParsedLayout | null } {
  const errors: LayoutFieldErrors = {};

  const seatCount = parseIntStrict(values.seatCount);
  if (seatCount === null) {
    errors.seatCount = "Enter a whole number between 1 and 120.";
  } else if (seatCount < 1 || seatCount > 120) {
    errors.seatCount = "Seat count must be between 1 and 120.";
  }

  const rows = parseIntStrict(values.rows);
  if (rows === null) {
    errors.rows = "Enter a whole number between 1 and 120.";
  } else if (rows < 1 || rows > 120) {
    errors.rows = "Rows must be between 1 and 120.";
  }

  const columns = parseIntStrict(values.columns);
  if (columns === null) {
    errors.columns = "Enter a whole number between 1 and 12.";
  } else if (columns < 1 || columns > 12) {
    errors.columns = "Columns must be between 1 and 12.";
  }

  const aisleAfter = parseIntStrict(values.aisleAfter);
  if (aisleAfter === null) {
    errors.aisleAfter = "Enter a whole number.";
  } else if (columns !== null && columns >= 1 && columns <= 12) {
    if (columns < 2) {
      errors.aisleAfter = "Add at least two columns before placing an aisle.";
    } else if (aisleAfter < 1 || aisleAfter >= columns) {
      errors.aisleAfter = `Aisle position must be between 1 and ${columns - 1}.`;
    }
  } else if (aisleAfter < 1) {
    errors.aisleAfter = "Aisle position must be at least 1.";
  }

  if (
    !errors.seatCount &&
    rows !== null &&
    columns !== null &&
    seatCount !== null &&
    rows * columns < seatCount
  ) {
    errors.seatCount = `Seat count exceeds the grid capacity of ${rows} × ${columns} = ${rows * columns}. Add rows or columns, or lower the seat count.`;
  }

  if (Object.keys(errors).length > 0) {
    return { errors, parsed: null };
  }

  return {
    errors: {},
    parsed: {
      seatCount: seatCount as number,
      rows: rows as number,
      columns: columns as number,
      aisleAfter: aisleAfter as number,
    },
  };
}

function mapLayoutServerPaths(
  details: Array<{ path?: string; message: string }>,
): LayoutFieldErrors {
  const mapped: LayoutFieldErrors = {};
  for (const detail of details) {
    switch (detail.path) {
      case "seatCount":
        mapped.seatCount = detail.message;
        break;
      case "layout.rows":
        mapped.rows = detail.message;
        break;
      case "layout.columns":
        mapped.columns = detail.message;
        break;
      case "layout.aisleAfter":
        mapped.aisleAfter = detail.message;
        break;
      case "layout":
        mapped.rows = detail.message;
        break;
      default:
        break;
    }
  }
  return mapped;
}

function focusFirstInvalid(ids: Array<[string | undefined, string]>) {
  for (const [error, id] of ids) {
    if (error) {
      document.getElementById(id)?.focus();
      return;
    }
  }
}

const LAYOUT_NUMBER_CLASS = "font-mono";

// ---------------------------------------------------------------------------
// Create dialog
// ---------------------------------------------------------------------------

interface CoachCreateDialogProps {
  trainId: string;
  onClose: () => void;
  onSaved: (result: CreateCoachResult) => void;
}

function CoachCreateDialog({
  trainId,
  onClose,
  onSaved,
}: CoachCreateDialogProps) {
  const [code, setCode] = useState("");
  const [seatClass, setSeatClass] = useState<SeatClass>("general");
  const [seatCount, setSeatCount] = useState("60");
  const [rows, setRows] = useState("10");
  const [columns, setColumns] = useState("6");
  const [aisleAfter, setAisleAfter] = useState("3");
  const [fieldErrors, setFieldErrors] = useState<LayoutFieldErrors>({});
  const [codeError, setCodeError] = useState<string | undefined>(undefined);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const preview = validateLayoutFields({
    seatCount,
    rows,
    columns,
    aisleAfter,
  }).parsed;
  const previewSeatCount = parseIntStrict(seatCount) ?? 60;
  const previewRows = parseIntStrict(rows) ?? 10;
  const previewColumns = parseIntStrict(columns) ?? 6;
  const previewAisle = parseIntStrict(aisleAfter) ?? 3;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const trimmedCode = code.trim();
    let nextCodeError: string | undefined;
    if (trimmedCode.length === 0) {
      nextCodeError = "Enter a coach code, for example S1.";
    } else if (trimmedCode.length > 20) {
      nextCodeError = "Keep the coach code to 20 characters or fewer.";
    }

    const { errors: nextLayoutErrors, parsed } = validateLayoutFields({
      seatCount,
      rows,
      columns,
      aisleAfter,
    });

    setCodeError(nextCodeError);
    setFieldErrors(nextLayoutErrors);
    setGeneralError(null);

    if (nextCodeError || !parsed) {
      focusFirstInvalid([
        [nextCodeError, "coach-code"],
        [nextLayoutErrors.seatCount, "coach-seat-count"],
        [nextLayoutErrors.rows, "coach-rows"],
        [nextLayoutErrors.columns, "coach-columns"],
        [nextLayoutErrors.aisleAfter, "coach-aisle-after"],
      ]);
      return;
    }

    setSubmitting(true);
    try {
      const result = await createCoach(trainId, {
        code: trimmedCode,
        class: seatClass,
        seatCount: parsed.seatCount,
        layout: {
          rows: parsed.rows,
          columns: parsed.columns,
          aisleAfter: parsed.aisleAfter,
        },
      });
      onSaved(result);
    } catch (cause: unknown) {
      if (cause instanceof ApiError) {
        if (cause.code === "CONFLICT") {
          setCodeError(
            cause.details[0]?.message ??
              "That coach code is already used on this train.",
          );
          document.getElementById("coach-code")?.focus();
          return;
        }
        if (cause.code === "VALIDATION_ERROR") {
          const mapped = mapLayoutServerPaths(cause.details);
          const codeIssue = cause.details.find(
            (detail) => detail.path === "code",
          );
          const classIssue = cause.details.find(
            (detail) => detail.path === "class",
          );
          const otherIssue = cause.details.find(
            (detail) =>
              detail.path === "trainId" ||
              (!mapped[detail.path as keyof LayoutFieldErrors] &&
                detail.path !== "code" &&
                detail.path !== "class"),
          );
          if (codeIssue || classIssue || Object.keys(mapped).length > 0) {
            setCodeError(codeIssue?.message);
            setFieldErrors(mapped);
            setGeneralError(classIssue?.message ?? null);
            focusFirstInvalid([
              [codeIssue?.message, "coach-code"],
              [mapped.seatCount, "coach-seat-count"],
              [mapped.rows, "coach-rows"],
              [mapped.columns, "coach-columns"],
              [mapped.aisleAfter, "coach-aisle-after"],
            ]);
            return;
          }
          if (otherIssue) {
            setGeneralError(otherIssue.message);
            return;
          }
        }
        if (cause.code === "COACH_LAYOUT_LOCKED") {
          setGeneralError(cause.message);
          return;
        }
        setGeneralError(cause.message || "We couldn't create the coach.");
      } else {
        setGeneralError("We couldn't create the coach. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="New coach"
      description="Choose a class and a seat grid. The server generates one numbered seat for every filled position."
      size="xl"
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
            form="coach-create-form"
            disabled={submitting}
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
          >
            {submitting ? <ButtonSpinner /> : null}
            {submitting ? "Generating seats…" : "Create coach"}
          </Button>
        </>
      }
    >
      <form
        id="coach-create-form"
        noValidate
        onSubmit={handleSubmit}
        className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
      >
        <div className="space-y-4">
          {generalError ? (
            <InlineAlert tone="error">{generalError}</InlineAlert>
          ) : null}

          <Field
            id="coach-code"
            label="Coach code"
            error={codeError}
            hint="Unique on this train, for example S1 or KA."
          >
            <Input
              id="coach-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              maxLength={20}
              autoComplete="off"
              spellCheck={false}
              placeholder="S1"
              disabled={submitting}
              data-autofocus="true"
              aria-invalid={codeError ? true : undefined}
              aria-describedby={
                codeError ? "coach-code-error" : "coach-code-hint"
              }
              className="font-mono tracking-wide"
            />
          </Field>

          <Field
            id="coach-class"
            label="Class"
            hint={SEAT_CLASS_DESCRIPTIONS[seatClass]}
          >
            <Select
              id="coach-class"
              value={seatClass}
              onChange={(event) => setSeatClass(event.target.value as SeatClass)}
              disabled={submitting}
              aria-invalid={generalError ? true : undefined}
            >
              {SEAT_CLASSES.map((value) => (
                <option key={value} value={value}>
                  {SEAT_CLASS_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            id="coach-seat-count"
            label="Seat count"
            error={fieldErrors.seatCount}
            hint="1–120 seats. Must fit inside the grid capacity."
          >
            <Input
              id="coach-seat-count"
              type="number"
              inputMode="numeric"
              min={1}
              max={120}
              step={1}
              value={seatCount}
              onChange={(event) => setSeatCount(event.target.value)}
              disabled={submitting}
              aria-invalid={fieldErrors.seatCount ? true : undefined}
              aria-describedby={
                fieldErrors.seatCount
                  ? "coach-seat-count-error"
                  : "coach-seat-count-hint"
              }
              className={LAYOUT_NUMBER_CLASS}
            />
          </Field>

          <fieldset className="rounded-xl border border-border bg-background/50 p-3.5">
            <legend className="px-1 text-sm font-medium text-foreground">
              Seat grid
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field id="coach-rows" label="Rows" error={fieldErrors.rows}>
                <Input
                  id="coach-rows"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={120}
                  step={1}
                  value={rows}
                  onChange={(event) => setRows(event.target.value)}
                  disabled={submitting}
                  aria-invalid={fieldErrors.rows ? true : undefined}
                  aria-describedby={
                    fieldErrors.rows ? "coach-rows-error" : undefined
                  }
                  className={LAYOUT_NUMBER_CLASS}
                />
              </Field>
              <Field
                id="coach-columns"
                label="Columns"
                error={fieldErrors.columns}
              >
                <Input
                  id="coach-columns"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={12}
                  step={1}
                  value={columns}
                  onChange={(event) => setColumns(event.target.value)}
                  disabled={submitting}
                  aria-invalid={fieldErrors.columns ? true : undefined}
                  aria-describedby={
                    fieldErrors.columns ? "coach-columns-error" : undefined
                  }
                  className={LAYOUT_NUMBER_CLASS}
                />
              </Field>
              <Field
                id="coach-aisle-after"
                label="Aisle after"
                error={fieldErrors.aisleAfter}
              >
                <Select
                  id="coach-aisle-after"
                  value={aisleAfter}
                  onChange={(event) => setAisleAfter(event.target.value)}
                  disabled={submitting}
                  aria-invalid={fieldErrors.aisleAfter ? true : undefined}
                  aria-describedby={
                    fieldErrors.aisleAfter
                      ? "coach-aisle-after-error"
                      : undefined
                  }
                  className={LAYOUT_NUMBER_CLASS}
                >
                  {Array.from({ length: 11 }, (_, index) => index + 1).map(
                    (position) => (
                      <option
                        key={position}
                        value={position}
                        disabled={
                          previewColumns >= 2 && position >= previewColumns
                        }
                      >
                        Column {columnLetter(position)}
                        {previewColumns >= 2 && position >= previewColumns
                          ? " (needs more columns)"
                          : ""}
                      </option>
                    ),
                  )}
                </Select>
              </Field>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
              Rows 1–120, columns 1–12 (A–L). The aisle sits after the chosen
              column and does not consume a seat position.
            </p>
          </fieldset>
        </div>

        <div className="min-w-0">
          <p className="mb-2 text-sm font-medium text-foreground">
            Live seat preview
          </p>
          <CoachLayoutPreview
            layout={{
              rows: previewRows,
              columns: previewColumns,
              aisleAfter: previewAisle,
            }}
            seatCount={previewSeatCount}
            seatClass={seatClass}
          />
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {preview
              ? `Ready to generate ${preview.seatCount} ${SEAT_CLASS_LABELS[seatClass]} seat${preview.seatCount === 1 ? "" : "s"}.`
              : "Fix the highlighted fields to see the exact generated seats."}
          </p>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Edit dialog
// ---------------------------------------------------------------------------

interface CoachEditDialogProps {
  coach: Coach;
  onClose: () => void;
  onSaved: (coach: Coach) => void;
  onReload: () => void;
}

function CoachEditDialog({
  coach,
  onClose,
  onSaved,
  onReload,
}: CoachEditDialogProps) {
  const [seatClass, setSeatClass] = useState<SeatClass>(coach.class);
  const [seatCount, setSeatCount] = useState(String(coach.seatCount));
  const [rows, setRows] = useState(String(coach.layout.rows));
  const [columns, setColumns] = useState(String(coach.layout.columns));
  const [aisleAfter, setAisleAfter] = useState(String(coach.layout.aisleAfter));
  const [active, setActive] = useState(coach.active);
  const [fieldErrors, setFieldErrors] = useState<LayoutFieldErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const previewSeatCount = parseIntStrict(seatCount) ?? coach.seatCount;
  const previewRows = parseIntStrict(rows) ?? coach.layout.rows;
  const previewColumns = parseIntStrict(columns) ?? coach.layout.columns;
  const previewAisle = parseIntStrict(aisleAfter) ?? coach.layout.aisleAfter;
  const hasSchedulesHint =
    "Once any schedule exists for this train, class, seat count, and column layout are locked by the server. Rows (while capacity still fits the seat count), aisle position, and active status stay editable.";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const { errors: nextErrors, parsed } = validateLayoutFields({
      seatCount,
      rows,
      columns,
      aisleAfter,
    });
    setFieldErrors(nextErrors);
    setGeneralError(null);
    setLocked(false);
    setConflict(false);

    if (!parsed) {
      focusFirstInvalid([
        [nextErrors.seatCount, "coach-edit-seat-count"],
        [nextErrors.rows, "coach-edit-rows"],
        [nextErrors.columns, "coach-edit-columns"],
        [nextErrors.aisleAfter, "coach-edit-aisle-after"],
      ]);
      return;
    }

    const payload: UpdateCoachInput = {};
    if (active !== coach.active) payload.active = active;
    if (seatClass !== coach.class) payload.class = seatClass;
    if (parsed.seatCount !== coach.seatCount) payload.seatCount = parsed.seatCount;
    const layoutChanged =
      parsed.rows !== coach.layout.rows ||
      parsed.columns !== coach.layout.columns ||
      parsed.aisleAfter !== coach.layout.aisleAfter;
    if (layoutChanged) {
      payload.layout = {
        rows: parsed.rows,
        columns: parsed.columns,
        aisleAfter: parsed.aisleAfter,
      };
    }

    if (Object.keys(payload).length === 0) {
      setGeneralError("Change at least one field before saving.");
      return;
    }

    setSubmitting(true);
    try {
      const updated = await updateCoach(coach.id, payload, coach.version);
      onSaved(updated);
    } catch (cause: unknown) {
      if (cause instanceof ApiError) {
        if (cause.code === "VERSION_CONFLICT") {
          setConflict(true);
          setGeneralError(
            "This coach was changed by someone else since you opened it. Reload the list and open it again to see the latest version.",
          );
          return;
        }
        if (cause.code === "COACH_LAYOUT_LOCKED") {
          setLocked(true);
          setGeneralError(cause.message);
          return;
        }
        if (cause.code === "CONFLICT") {
          setGeneralError(cause.message);
          return;
        }
        if (cause.code === "VALIDATION_ERROR") {
          const mapped = mapLayoutServerPaths(cause.details);
          const otherIssue = cause.details.find(
            (detail) =>
              detail.path !== "seatCount" &&
              detail.path !== "layout.rows" &&
              detail.path !== "layout.columns" &&
              detail.path !== "layout.aisleAfter" &&
              detail.path !== "layout",
          );
          if (Object.keys(mapped).length > 0) {
            setFieldErrors(mapped);
            focusFirstInvalid([
              [mapped.seatCount, "coach-edit-seat-count"],
              [mapped.rows, "coach-edit-rows"],
              [mapped.columns, "coach-edit-columns"],
              [mapped.aisleAfter, "coach-edit-aisle-after"],
            ]);
            return;
          }
          if (otherIssue) {
            setGeneralError(otherIssue.message);
            return;
          }
        }
        setGeneralError(cause.message || "We couldn't update the coach.");
      } else {
        setGeneralError("We couldn't update the coach. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit coach ${coach.code}`}
      description={`${SEAT_CLASS_LABELS[coach.class]} · ${coach.seatCount} seats · version ${coach.version}`}
      size="xl"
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
            form="coach-edit-form"
            disabled={submitting}
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
          >
            {submitting ? <ButtonSpinner /> : null}
            {submitting ? "Saving…" : "Save changes"}
          </Button>
        </>
      }
    >
      <form
        id="coach-edit-form"
        noValidate
        onSubmit={handleSubmit}
        className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
      >
        <div className="space-y-4">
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
          ) : locked ? (
            <InlineAlert tone="warning">{generalError}</InlineAlert>
          ) : generalError ? (
            <InlineAlert tone="error">{generalError}</InlineAlert>
          ) : null}

          <InlineAlert tone="info">
            {hasSchedulesHint}
          </InlineAlert>

          <Field
            id="coach-edit-code"
            label="Coach code"
            hint="Codes can't be changed after creation."
          >
            <Input
              id="coach-edit-code"
              value={coach.code}
              readOnly
              disabled
              className="font-mono tracking-wide"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="coach-edit-class"
              label="Class"
              hint={SEAT_CLASS_DESCRIPTIONS[seatClass]}
            >
              <Select
                id="coach-edit-class"
                value={seatClass}
                onChange={(event) =>
                  setSeatClass(event.target.value as SeatClass)
                }
                disabled={submitting}
                data-autofocus="true"
              >
                {SEAT_CLASSES.map((value) => (
                  <option key={value} value={value}>
                    {SEAT_CLASS_LABELS[value]}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              id="coach-edit-seat-count"
              label="Seat count"
              error={fieldErrors.seatCount}
            >
              <Input
                id="coach-edit-seat-count"
                type="number"
                inputMode="numeric"
                min={1}
                max={120}
                step={1}
                value={seatCount}
                onChange={(event) => setSeatCount(event.target.value)}
                disabled={submitting}
                aria-invalid={fieldErrors.seatCount ? true : undefined}
                aria-describedby={
                  fieldErrors.seatCount
                    ? "coach-edit-seat-count-error"
                    : undefined
                }
                className={LAYOUT_NUMBER_CLASS}
              />
            </Field>
          </div>

          <fieldset className="rounded-xl border border-border bg-background/50 p-3.5">
            <legend className="px-1 text-sm font-medium text-foreground">
              Seat grid
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field
                id="coach-edit-rows"
                label="Rows"
                error={fieldErrors.rows}
              >
                <Input
                  id="coach-edit-rows"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={120}
                  step={1}
                  value={rows}
                  onChange={(event) => setRows(event.target.value)}
                  disabled={submitting}
                  aria-invalid={fieldErrors.rows ? true : undefined}
                  aria-describedby={
                    fieldErrors.rows ? "coach-edit-rows-error" : undefined
                  }
                  className={LAYOUT_NUMBER_CLASS}
                />
              </Field>
              <Field
                id="coach-edit-columns"
                label="Columns"
                error={fieldErrors.columns}
              >
                <Input
                  id="coach-edit-columns"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={12}
                  step={1}
                  value={columns}
                  onChange={(event) => setColumns(event.target.value)}
                  disabled={submitting}
                  aria-invalid={fieldErrors.columns ? true : undefined}
                  aria-describedby={
                    fieldErrors.columns ? "coach-edit-columns-error" : undefined
                  }
                  className={LAYOUT_NUMBER_CLASS}
                />
              </Field>
              <Field
                id="coach-edit-aisle-after"
                label="Aisle after"
                error={fieldErrors.aisleAfter}
              >
                <Select
                  id="coach-edit-aisle-after"
                  value={aisleAfter}
                  onChange={(event) => setAisleAfter(event.target.value)}
                  disabled={submitting}
                  aria-invalid={fieldErrors.aisleAfter ? true : undefined}
                  aria-describedby={
                    fieldErrors.aisleAfter
                      ? "coach-edit-aisle-after-error"
                      : undefined
                  }
                  className={LAYOUT_NUMBER_CLASS}
                >
                  {Array.from({ length: 11 }, (_, index) => index + 1).map(
                    (position) => (
                      <option
                        key={position}
                        value={position}
                        disabled={
                          previewColumns >= 2 && position >= previewColumns
                        }
                      >
                        Column {columnLetter(position)}
                        {previewColumns >= 2 && position >= previewColumns
                          ? " (needs more columns)"
                          : ""}
                      </option>
                    ),
                  )}
                </Select>
              </Field>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
              Changing class, seat count, or column layout regenerates every
              seat while the train has no schedules. Changing only rows (within
              capacity) or aisle position keeps existing seat numbers.
            </p>
          </fieldset>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-background/60 px-3.5 py-3">
            <input
              type="checkbox"
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
              disabled={submitting}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">
                Active coach
              </span>
              <span className="block text-xs leading-relaxed text-muted-foreground">
                Turn off to retire. Its seats stay on file but it no longer
                counts as active stock.
              </span>
            </span>
          </label>
        </div>

        <div className="min-w-0">
          <p className="mb-2 text-sm font-medium text-foreground">
            Live seat preview
          </p>
          <CoachLayoutPreview
            layout={{
              rows: previewRows,
              columns: previewColumns,
              aisleAfter: previewAisle,
            }}
            seatCount={previewSeatCount}
            seatClass={seatClass}
          />
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Current saved layout: {coach.layout.rows} × {coach.layout.columns},
            aisle after column {columnLetter(coach.layout.aisleAfter)}, seat
            numbers starting at 1A.
          </p>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Seats dialog
// ---------------------------------------------------------------------------

interface CoachSeatsDialogProps {
  coach: Coach;
  onClose: () => void;
}

function CoachSeatsDialog({ coach, onClose }: CoachSeatsDialogProps) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PageResult<Seat> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    listCoachSeats(
      coach.id,
      { page, limit: SEATS_PAGE_SIZE },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(describeApiError(cause, "We couldn't load the seats."));
        setLoading(false);
      });

    return () => controller.abort();
  }, [coach.id, page, reloadKey]);

  const rows = data?.items ?? [];
  const meta = data?.meta;
  const total = meta?.total ?? 0;

  return (
    <Modal
      open
      onClose={onClose}
      title={`Seats in coach ${coach.code}`}
      description={`${SEAT_CLASS_LABELS[coach.class]} · ${coach.seatCount} seats · layout ${coach.layout.rows} × ${coach.layout.columns}, aisle after column ${columnLetter(coach.layout.aisleAfter)}`}
      size="lg"
      footer={
        <Button
          type="button"
          variant="outline"
          className="h-10 rounded-lg"
          onClick={onClose}
        >
          Close
        </Button>
      }
    >
      {error && !loading ? (
        <ErrorPanel
          message={error}
          onRetry={() => setReloadKey((key) => key + 1)}
        />
      ) : (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-border">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">
                  Generated seats for coach {coach.code}
                </caption>
                <thead>
                  <tr className="border-b border-border bg-background/60">
                    <th
                      scope="col"
                      className="px-4 py-2.5 text-xs font-semibold text-muted-foreground"
                    >
                      Seat
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-2.5 text-xs font-semibold text-muted-foreground"
                    >
                      Class
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-2.5 text-xs font-semibold text-muted-foreground"
                    >
                      Grid position
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-2.5 text-xs font-semibold text-muted-foreground"
                    >
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody aria-busy={loading}>
                  {loading
                    ? Array.from({ length: 6 }).map((_, index) => (
                        <tr
                          key={`seat-skeleton-${index}`}
                          className="border-b border-border/70 last:border-b-0"
                        >
                          {Array.from({ length: 4 }).map((__, cellIndex) => (
                            <td
                              key={cellIndex}
                              className="px-4 py-3"
                            >
                              <span
                                aria-hidden
                                className="block h-4 w-16 animate-pulse rounded-full bg-muted motion-reduce:animate-none"
                              />
                            </td>
                          ))}
                        </tr>
                      ))
                    : rows.map((seat) => (
                        <tr
                          key={seat.id}
                          className="border-b border-border/70 last:border-b-0"
                        >
                          <td className="px-4 py-2.5 font-mono text-sm font-semibold text-foreground">
                            {seat.seatNumber}
                          </td>
                          <td className="px-4 py-2.5 text-foreground">
                            {SEAT_CLASS_LABELS[seat.class]}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                            Row {seat.position.row} · Column{" "}
                            {columnLetter(seat.position.column)}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge active={seat.active} />
                          </td>
                        </tr>
                      ))}
                  {!loading && rows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-sm text-muted-foreground">
                        No seats are stored for this coach.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>

          <p role="status" className="sr-only">
            {loading
              ? "Loading seats…"
              : `${rows.length} seat(s) shown of ${total}.`}
          </p>

          {meta && total > 0 ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="font-mono text-xs text-muted-foreground">
                Showing {(page - 1) * SEATS_PAGE_SIZE + 1}–
                {Math.min(page * SEATS_PAGE_SIZE, total)} of {total}
              </p>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-muted-foreground">
                  Page {page} / {Math.max(1, meta.totalPages ?? 1)}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-lg"
                  disabled={loading || page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-lg"
                  disabled={loading || !meta.hasNext}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function AdminCoachesPage({ trainId }: { trainId: string }) {
  const [train, setTrain] = useState<Train | null>(null);
  const [trainLoading, setTrainLoading] = useState(true);
  const [trainError, setTrainError] = useState<string | null>(null);
  const [trainReloadKey, setTrainReloadKey] = useState(0);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PageResult<Coach> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [editor, setEditor] = useState<
    { mode: "create" } | { mode: "edit"; coach: Coach } | null
  >(null);
  const [seatsCoach, setSeatsCoach] = useState<Coach | null>(null);

  const [deleting, setDeleting] = useState<Coach | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const { toasts, push, dismiss } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    setTrainLoading(true);
    setTrainError(null);

    getAdminTrain(trainId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setTrain(result);
        setTrainLoading(false);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setTrainError(describeApiError(cause, "We couldn't load this train."));
        setTrainLoading(false);
      });

    return () => controller.abort();
  }, [trainId, trainReloadKey]);

  useEffect(() => {
    if (!train) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    listTrainCoaches(
      trainId,
      {
        page,
        limit: PAGE_SIZE,
        active:
          statusFilter === "all" ? undefined : statusFilter === "active",
      },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(describeApiError(cause, "We couldn't load coaches."));
        setLoading(false);
      });

    return () => controller.abort();
  }, [train, trainId, page, statusFilter, reloadKey]);

  const rows = data?.items ?? [];
  const meta = data?.meta;
  const filtered = statusFilter !== "all";

  function refreshList() {
    setReloadKey((key) => key + 1);
  }

  function refreshTrain() {
    setTrainReloadKey((key) => key + 1);
  }

  function handleStatusChange(value: StatusFilter) {
    setStatusFilter(value);
    setPage(1);
  }

  function handleCreated(result: CreateCoachResult) {
    setEditor(null);
    push({
      tone: "success",
      title: `Coach ${result.coach.code} created`,
      description: `${result.coach.seatCount} ${SEAT_CLASS_LABELS[result.coach.class]} seat${result.coach.seatCount === 1 ? "" : "s"} generated.`,
    });
    setPage(1);
    refreshList();
    refreshTrain();
  }

  function handleUpdated(updated: Coach) {
    setEditor(null);
    push({
      tone: "success",
      title: `Coach ${updated.code} updated`,
      description: `${SEAT_CLASS_LABELS[updated.class]} · ${updated.seatCount} seats · version ${updated.version}`,
    });
    refreshList();
    refreshTrain();
  }

  function openDelete(coach: Coach) {
    setDeleting(coach);
    setDeleteError(null);
  }

  function closeDelete() {
    if (deletePending) return;
    setDeleting(null);
    setDeleteError(null);
  }

  async function confirmDelete() {
    if (!deleting || deletePending) return;
    const target = deleting;
    setDeletePending(true);
    setDeleteError(null);
    try {
      await deleteCoach(target.id);

      // The server retires the coach when the train has a schedule and hard
      // deletes it otherwise, both with 204. Check which happened so the toast
      // tells the truth.
      let outcome: "retired" | "deleted" | "unknown" = "unknown";
      try {
        await getAdminCoach(target.id);
        outcome = "retired";
      } catch (probeError: unknown) {
        if (probeError instanceof ApiError && probeError.code === "NOT_FOUND") {
          outcome = "deleted";
        }
      }

      setDeleting(null);
      push({
        tone: "success",
        title:
          outcome === "retired"
            ? `Coach ${target.code} retired`
            : outcome === "deleted"
              ? `Coach ${target.code} deleted`
              : `Coach ${target.code} removed`,
        description:
          outcome === "retired"
            ? "A schedule references this train, so the coach and its seats were kept and deactivated."
            : outcome === "deleted"
              ? "The coach and its generated seats were removed."
              : "Refresh the list to confirm the coach's final state.",
      });
      if (rows.length === 1 && page > 1) setPage(page - 1);
      else refreshList();
      refreshTrain();
    } catch (cause: unknown) {
      setDeleteError(
        describeApiError(cause, "We couldn't remove the coach."),
      );
    } finally {
      setDeletePending(false);
    }
  }

  const columns: DataTableColumn<Coach>[] = [
    {
      key: "code",
      header: "Code",
      sortValue: (row) => row.code,
      render: (row) => (
        <span className="font-mono text-sm font-semibold tracking-wide text-foreground">
          {row.code}
        </span>
      ),
    },
    {
      key: "class",
      header: "Class",
      sortValue: (row) => SEAT_CLASS_LABELS[row.class],
      render: (row) => (
        <span className="font-medium whitespace-nowrap text-foreground">
          {SEAT_CLASS_LABELS[row.class]}
        </span>
      ),
    },
    {
      key: "seatCount",
      header: "Seats",
      align: "right",
      sortValue: (row) => row.seatCount,
      render: (row) => (
        <span className="font-mono text-sm font-semibold text-foreground">
          {row.seatCount}
        </span>
      ),
    },
    {
      key: "layout",
      header: "Layout",
      sortValue: (row) =>
        row.layout.rows * row.layout.columns,
      render: (row) => (
        <span className="font-mono text-xs whitespace-nowrap text-muted-foreground">
          {row.layout.rows} × {row.layout.columns} · aisle after{" "}
          {columnLetter(row.layout.aisleAfter)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (row) => (row.active ? 1 : 0),
      render: (row) => <StatusBadge active={row.active} />,
    },
    {
      key: "version",
      header: "Version",
      sortValue: (row) => row.version,
      render: (row) => (
        <span className="font-mono text-xs text-muted-foreground">
          v{row.version}
        </span>
      ),
    },
    {
      key: "updatedAt",
      header: "Updated",
      sortValue: (row) => new Date(row.updatedAt).getTime(),
      render: (row) => (
        <time
          dateTime={row.updatedAt}
          title={row.updatedAt}
          className="font-mono text-xs whitespace-nowrap text-muted-foreground"
        >
          {formatDateTime(row.updatedAt)}
        </time>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      headerClassName: "w-px",
      cellClassName: "whitespace-nowrap",
      render: (row) => (
        <div className="inline-flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 rounded-lg"
            onClick={() => setSeatsCoach(row)}
            aria-label={`View seats in coach ${row.code}`}
          >
            <Eye aria-hidden />
            Seats
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 rounded-lg"
            onClick={() => setEditor({ mode: "edit", coach: row })}
            aria-label={`Edit coach ${row.code}`}
          >
            <Pencil aria-hidden />
            Edit
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => openDelete(row)}
            aria-label={`Delete coach ${row.code}`}
          >
            <Trash2 aria-hidden />
            Delete
          </Button>
        </div>
      ),
    },
  ];

  const crumbs = [
    { label: "Admin", href: "/admin" },
    { label: "Trains", href: "/admin/trains" },
    ...(train
      ? [{ label: `Train ${train.number}`, href: "/admin/trains" }]
      : []),
    { label: "Coaches" },
  ];

  if (!train && trainLoading) {
    return (
      <>
        <AdminPageHeader title="Coaches" crumbs={crumbs} />
        <div
          aria-busy="true"
          className="rounded-2xl border border-border bg-card p-6"
        >
          <p role="status" className="sr-only">
            Loading train…
          </p>
          <div
            aria-hidden
            className="animate-pulse space-y-3 motion-reduce:animate-none"
          >
            <span className="block h-5 w-56 rounded-full bg-muted" />
            <span className="block h-4 w-80 max-w-full rounded-full bg-muted" />
            <span className="mt-4 block h-48 rounded-xl bg-muted" />
          </div>
        </div>
      </>
    );
  }

  if (!train) {
    return (
      <>
        <AdminPageHeader title="Coaches" crumbs={crumbs} />
        <div className="rounded-2xl border border-border bg-card">
          <ErrorPanel
            message={trainError ?? "We couldn't load this train."}
            onRetry={refreshTrain}
          />
          <div className="flex justify-center px-6 pb-8">
            <Link
              href="/admin/trains"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              Back to trains
            </Link>
          </div>
        </div>
      </>
    );
  }

  const trainIsActive = train.active;

  return (
    <>
      <AdminPageHeader
        title="Coaches"
        description={
          <span className="block">
            <span className="font-medium text-foreground">
              Train {train.number} · {train.name}
            </span>
            <span className="mt-0.5 block">
              {train.operator || "No operator"} · {train.activeCoachCount ?? 0}{" "}
              active of {train.coachCount ?? 0} coach
              {(train.coachCount ?? 0) === 1 ? "" : "es"} · each coach&apos;s
              layout generates its numbered seats.
            </span>
          </span>
        }
        crumbs={crumbs}
        actions={
          <Button
            type="button"
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
            disabled={!trainIsActive}
            title={
              trainIsActive
                ? undefined
                : "Retired trains cannot receive new coaches."
            }
            onClick={() => setEditor({ mode: "create" })}
          >
            <Plus aria-hidden />
            New coach
          </Button>
        }
      />

      {!trainIsActive ? (
        <InlineAlert tone="warning" className="mb-4">
          <span className="font-semibold">This train is retired.</span> Existing
          coaches stay editable and visible, but new coaches cannot be added
          until the train is made active again from the{" "}
          <Link
            href="/admin/trains"
            className="font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            Trains list
          </Link>
          .
        </InlineAlert>
      ) : null}

      <DataTable
        ariaLabel={`Coaches on train ${train.number}`}
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        loading={loading || trainLoading}
        error={error}
        onRetry={refreshList}
        initialSort={{ key: "code", direction: "asc" }}
        toolbar={
          <TableToolbar>
            <Select
              value={statusFilter}
              onChange={(event) =>
                handleStatusChange(event.target.value as StatusFilter)
              }
              aria-label="Filter coaches by status"
              wrapperClassName="w-full sm:w-44"
              className="h-10"
            >
              <option value="all">All statuses</option>
              <option value="active">Active only</option>
              <option value="retired">Retired only</option>
            </Select>
            <p className="text-xs text-muted-foreground sm:ml-1">
              Coaches are ordered by code on this train.
            </p>
          </TableToolbar>
        }
        emptyState={
          filtered ? (
            <EmptyState
              compact
              icon={<Armchair aria-hidden className="size-5" />}
              title="No coaches match this status"
              description="No coach on this train is in the selected state. Switch back to all statuses to see every coach."
              action={
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 rounded-lg"
                  onClick={() => handleStatusChange("all")}
                >
                  Show all coaches
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<Armchair aria-hidden className="size-5" />}
              title="No coaches on this train yet"
              description={
                trainIsActive
                  ? "A coach's layout generates its numbered seats. Create the first coach, for example code S1 with 60 general seats in a 10 × 6 grid."
                  : "This train has no coaches, and retired trains cannot receive new ones. Make the train active again from Trains first."
              }
              action={
                trainIsActive ? (
                  <Button
                    type="button"
                    className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
                    onClick={() => setEditor({ mode: "create" })}
                  >
                    <Plus aria-hidden />
                    Create the first coach
                  </Button>
                ) : (
                  <Link
                    href="/admin/trains"
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <TrainFront aria-hidden className="size-4" />
                    Back to trains
                  </Link>
                )
              }
            />
          )
        }
        pagination={
          meta
            ? {
                page: meta.page ?? page,
                limit: meta.limit ?? PAGE_SIZE,
                total: meta.total ?? 0,
                totalPages: meta.totalPages ?? 1,
                hasNext: meta.hasNext ?? false,
                onPageChange: (nextPage) => setPage(nextPage),
              }
            : null
        }
      />

      {editor?.mode === "create" ? (
        <CoachCreateDialog
          trainId={train.id}
          onClose={() => setEditor(null)}
          onSaved={handleCreated}
        />
      ) : null}

      {editor?.mode === "edit" ? (
        <CoachEditDialog
          coach={editor.coach}
          onClose={() => setEditor(null)}
          onSaved={handleUpdated}
          onReload={() => {
            setEditor(null);
            refreshList();
            refreshTrain();
            push({
              tone: "info",
              title: "List reloaded",
              description: "Open the coach again to edit its latest version.",
            });
          }}
        />
      ) : null}

      {seatsCoach ? (
        <CoachSeatsDialog
          key={seatsCoach.id}
          coach={seatsCoach}
          onClose={() => setSeatsCoach(null)}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        onClose={closeDelete}
        title={deleting ? `Delete coach ${deleting.code}?` : "Delete coach?"}
        description={
          deleting
            ? `${SEAT_CLASS_LABELS[deleting.class]} · ${deleting.seatCount} seats · layout ${deleting.layout.rows} × ${deleting.layout.columns}`
            : undefined
        }
        confirmLabel="Delete coach"
        destructive
        pending={deletePending}
        error={deleteError}
        onConfirm={confirmDelete}
      >
        {deleting ? (
          <>
            <p>
              The server decides based on schedule history: when any schedule
              references this train, the coach and its seats are kept and
              deactivated so existing bookings stay valid. Otherwise the coach
              and its generated seats are removed permanently.
            </p>
            <p className="text-xs text-muted-foreground">
              Version {deleting.version} · last updated{" "}
              <time dateTime={deleting.updatedAt}>
                {formatDateTime(deleting.updatedAt)}
              </time>
            </p>
          </>
        ) : null}
      </ConfirmDialog>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
