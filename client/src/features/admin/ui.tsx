"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  LoaderCircle,
  RefreshCw,
  Search,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/services/api-client";
import { cn } from "@/lib/utils";

// Admin mutations use the ink-on-paper treatment so they never read as the
// passenger-facing rail-green CTA.
export const ADMIN_PRIMARY_BUTTON =
  "rounded-lg bg-foreground text-background shadow-sm hover:bg-foreground/88 focus-visible:ring-foreground/30";
export const ADMIN_DESTRUCTIVE_BUTTON =
  "rounded-lg bg-destructive text-white shadow-sm hover:bg-destructive/90 focus-visible:ring-destructive/30";

const DATE_TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Formats an ISO timestamp in Asia/Dhaka (UTC+6) per the database design. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return DATE_TIME_FORMAT.format(date).replace(",", "");
}

export function describeApiError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message || fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** Available as an inline stepper/spinner inside submit buttons. */
export function ButtonSpinner() {
  return (
    <LoaderCircle
      aria-hidden
      className="size-4 animate-spin motion-reduce:animate-none"
    />
  );
}

// ---------------------------------------------------------------------------
// Page header
// ---------------------------------------------------------------------------

export interface Breadcrumb {
  label: string;
  href?: string;
}

interface AdminPageHeaderProps {
  title: string;
  description?: ReactNode;
  crumbs?: Breadcrumb[];
  actions?: ReactNode;
}

export function AdminPageHeader({
  title,
  description,
  crumbs,
  actions,
}: AdminPageHeaderProps) {
  return (
    <header className="mb-6 flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {crumbs && crumbs.length > 0 ? (
          <nav aria-label="Breadcrumb" className="mb-2 text-sm text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-2">
              {crumbs.map((crumb, index) => (
                <li key={`${crumb.label}-${index}`} className="flex items-center gap-2">
                  {crumb.href ? (
                    <Link
                      href={crumb.href}
                      className="rounded-sm transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span
                      aria-current="page"
                      className="font-medium text-foreground"
                    >
                      {crumb.label}
                    </span>
                  )}
                  {index < crumbs.length - 1 ? (
                    <span aria-hidden>/</span>
                  ) : null}
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <h1 className="font-heading text-3xl leading-[1.05] tracking-tight text-foreground sm:text-4xl">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </header>
  );
}

// ---------------------------------------------------------------------------
// Badges, alerts, fields
// ---------------------------------------------------------------------------

export function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset whitespace-nowrap",
        active
          ? "bg-primary/10 text-primary ring-primary/20"
          : "bg-muted text-muted-foreground ring-border",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          active ? "bg-primary" : "bg-muted-foreground/70",
        )}
      />
      {active ? "Active" : "Retired"}
    </span>
  );
}

interface InlineAlertProps {
  tone?: "error" | "warning" | "info";
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function InlineAlert({
  tone = "error",
  children,
  action,
  className,
}: InlineAlertProps) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex flex-col gap-2 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-start sm:justify-between",
        tone === "error" && "border-destructive/30 bg-destructive/5 text-foreground",
        tone === "warning" && "border-signal/40 bg-accent/60 text-foreground",
        tone === "info" && "border-border bg-secondary/60 text-foreground",
        className,
      )}
    >
      <span className="flex min-w-0 items-start gap-2.5">
        <AlertCircle
          aria-hidden
          className={cn(
            "mt-0.5 size-4 shrink-0",
            tone === "error" ? "text-destructive" : "text-signal",
          )}
        />
        <span className="min-w-0 leading-relaxed">{children}</span>
      </span>
      {action ? <span className="shrink-0">{action}</span> : null}
    </div>
  );
}

interface FieldProps {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
  optional?: boolean;
  children: ReactNode;
}

export function Field({
  id,
  label,
  hint,
  error,
  className,
  optional,
  children,
}: FieldProps) {
  return (
    <div className={cn("min-w-0", className)}>
      <Label htmlFor={id} className="mb-1.5">
        {label}
        {optional ? (
          <span className="text-xs font-normal text-muted-foreground">
            Optional
          </span>
        ) : null}
      </Label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type SelectProps = ComponentProps<"select"> & { wrapperClassName?: string };

export function Select({
  wrapperClassName,
  className,
  children,
  ...props
}: SelectProps) {
  return (
    <div className={cn("relative min-w-0", wrapperClassName)}>
      <select
        {...props}
        className={cn(
          "flex h-11 w-full appearance-none rounded-lg border border-input bg-card py-2 pr-9 pl-3.5 text-base text-foreground shadow-[0_1px_0_rgba(18,26,22,0.03)] transition-[border-color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-55 aria-invalid:border-destructive md:text-sm dark:bg-input/30",
          className,
        )}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
  className,
}: SearchInputProps) {
  return (
    <div className={cn("relative w-full sm:max-w-xs", className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-10 pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

// ---------------------------------------------------------------------------
// Modal + confirm dialog
// ---------------------------------------------------------------------------

const MODAL_SIZES = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  "2xl": "max-w-5xl",
} as const;

export type ModalSize = keyof typeof MODAL_SIZES;

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  size?: ModalSize;
  closeDisabled?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  size = "md",
  closeDisabled = false,
  footer,
  children,
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
        dialog
          .querySelector<HTMLElement>("[data-autofocus]")
          ?.focus();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!closeDisabled) onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !closeDisabled) onClose();
      }}
      className={cn(
        "m-auto w-[calc(100vw-2rem)] rounded-2xl border border-border bg-card p-0 text-card-foreground shadow-2xl shadow-pine/25 backdrop:bg-pine/45",
        MODAL_SIZES[size],
      )}
    >
      <div className="flex max-h-[min(88dvh,56rem)] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="font-heading text-2xl leading-tight tracking-tight text-foreground"
            >
              {title}
            </h2>
            {description ? (
              <p
                id={descriptionId}
                className="mt-1 text-sm leading-relaxed text-muted-foreground"
              >
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label="Close dialog"
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
          {children}
        </div>
        {footer ? (
          <div className="flex flex-col-reverse gap-2 border-t border-border bg-background/40 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
            {footer}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  pending?: boolean;
  error?: string | null;
  onConfirm: () => void;
  /** Optional escape hatch, e.g. "Retire station instead" after a conflict. */
  alternative?: {
    label: string;
    onClick: () => void;
    pending?: boolean;
    hint?: ReactNode;
  } | null;
}

export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = false,
  pending = false,
  error,
  onConfirm,
  alternative,
}: ConfirmDialogProps) {
  const busy = pending || Boolean(alternative?.pending);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="md"
      closeDisabled={busy}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-lg"
            onClick={onClose}
            disabled={busy}
          >
            {cancelLabel}
          </Button>
          {alternative ? (
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-lg border-signal/50 bg-accent/50 text-accent-foreground hover:bg-accent"
              onClick={alternative.onClick}
              disabled={busy}
            >
              {alternative.pending ? <ButtonSpinner /> : null}
              {alternative.label}
            </Button>
          ) : null}
          <Button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={cn(
              "h-10",
              destructive ? ADMIN_DESTRUCTIVE_BUTTON : ADMIN_PRIMARY_BUTTON,
            )}
          >
            {pending ? <ButtonSpinner /> : null}
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed text-foreground">
        {children}
        {alternative?.hint ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {alternative.hint}
          </p>
        ) : null}
        {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone: "success" | "error" | "info";
}

export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const push = useCallback(
    (toast: Omit<ToastItem, "id">) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((current) => [...current.slice(-2), { id, ...toast }]);
      const timer = window.setTimeout(
        () => dismiss(id),
        toast.tone === "error" ? 7000 : 4500,
      );
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((timer) => window.clearTimeout(timer));
      map.clear();
    };
  }, []);

  return { toasts, push, dismiss };
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-[80] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === "error" ? "alert" : "status"}
          className={cn(
            "pointer-events-auto flex items-start gap-3 rounded-xl border bg-card px-4 py-3 shadow-xl shadow-pine/15",
            toast.tone === "error" ? "border-destructive/35" : "border-border",
          )}
        >
          {toast.tone === "success" ? (
            <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          ) : toast.tone === "error" ? (
            <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
          ) : (
            <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-signal" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">{toast.title}</p>
            {toast.description ? (
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {toast.description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
            className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Empty / error states
// ---------------------------------------------------------------------------

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center px-6 text-center",
        compact ? "py-8" : "py-12",
      )}
    >
      {icon ? (
        <span className="grid size-11 place-items-center rounded-full bg-secondary text-primary">
          {icon}
        </span>
      ) : null}
      <h2 className="mt-4 font-heading text-2xl tracking-tight text-foreground">
        {title}
      </h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorPanel({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center px-6 py-10 text-center"
    >
      <span className="grid size-11 place-items-center rounded-full bg-destructive/10 text-destructive">
        <AlertCircle aria-hidden className="size-5" />
      </span>
      <h2 className="mt-4 font-heading text-2xl tracking-tight text-foreground">
        Something went wrong
      </h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        {message}
      </p>
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          className="mt-5 h-10 rounded-lg"
          onClick={onRetry}
        >
          <RefreshCw aria-hidden />
          Try again
        </Button>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// DataTable
// ---------------------------------------------------------------------------

export type SortDirection = "asc" | "desc";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  sortValue?: (row: T) => string | number;
  align?: "left" | "right";
  headerClassName?: string;
  cellClassName?: string;
}

export interface DataTablePagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  onPageChange: (page: number) => void;
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  toolbar?: ReactNode;
  emptyState?: ReactNode;
  pagination?: DataTablePagination | null;
  initialSort?: { key: string; direction: SortDirection } | null;
  ariaLabel: string;
}

export function TableToolbar({
  children,
  actions,
}: {
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {children}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  toolbar,
  emptyState,
  pagination,
  initialSort = null,
  ariaLabel,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<{
    key: string;
    direction: SortDirection;
  } | null>(initialSort);

  const sortedRows = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((candidate) => candidate.key === sort.key);
    if (!column?.sortValue) return rows;
    const direction = sort.direction === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av = column.sortValue!(a);
      const bv = column.sortValue!(b);
      if (typeof av === "number" && typeof bv === "number") {
        return (av - bv) * direction;
      }
      return (
        String(av).localeCompare(String(bv), undefined, {
          numeric: true,
          sensitivity: "base",
        }) * direction
      );
    });
  }, [rows, sort, columns]);

  function toggleSort(key: string) {
    setSort((current) => {
      if (!current || current.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  }

  const showEmpty = !loading && !error && rows.length === 0;

  return (
    <section
      aria-label={ariaLabel}
      className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(18,26,22,0.03)]"
    >
      {toolbar}
      <p role="status" className="sr-only">
        {loading ? "Loading…" : `${rows.length} row(s) shown.`}
      </p>

      {error && !loading ? (
        <ErrorPanel message={error} onRetry={onRetry} />
      ) : showEmpty ? (
        (emptyState ?? (
          <EmptyState
            title="Nothing here yet"
            description="Create the first record to see it listed here."
          />
        ))
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-full border-collapse text-left text-sm">
            <caption className="sr-only">{ariaLabel}</caption>
            <thead>
              <tr className="border-b border-border bg-background/60">
                {columns.map((column) => {
                  const activeSort = sort?.key === column.key ? sort : null;
                  const sortable = Boolean(column.sortValue);
                  return (
                    <th
                      key={column.key}
                      scope="col"
                      aria-sort={
                        sortable
                          ? activeSort
                            ? activeSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                          : undefined
                      }
                      className={cn(
                        "px-4 py-2.5 text-xs font-semibold whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5",
                        column.align === "right" && "text-right",
                        column.headerClassName,
                      )}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(column.key)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-sm transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none",
                            column.align === "right" && "flex-row-reverse",
                            activeSort && "text-foreground",
                          )}
                        >
                          {column.header}
                          {activeSort ? (
                            activeSort.direction === "asc" ? (
                              <ArrowUp aria-hidden className="size-3.5" />
                            ) : (
                              <ArrowDown aria-hidden className="size-3.5" />
                            )
                          ) : (
                            <ArrowUpDown
                              aria-hidden
                              className="size-3.5 opacity-55"
                            />
                          )}
                        </button>
                      ) : (
                        column.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody aria-busy={loading}>
              {loading
                ? Array.from({ length: 5 }).map((_, rowIndex) => (
                    <tr
                      key={`skeleton-${rowIndex}`}
                      className="border-b border-border/70 last:border-b-0"
                    >
                      {columns.map((column) => (
                        <td
                          key={column.key}
                          className="px-4 py-3.5 first:pl-5 last:pr-5"
                        >
                          <span
                            aria-hidden
                            className="block h-4 w-full max-w-32 animate-pulse rounded-full bg-muted motion-reduce:animate-none"
                          />
                        </td>
                      ))}
                    </tr>
                  ))
                : sortedRows.map((row) => (
                    <tr
                      key={rowKey(row)}
                      className="border-b border-border/70 transition-colors last:border-b-0 hover:bg-background/50"
                    >
                      {columns.map((column) => (
                        <td
                          key={column.key}
                          className={cn(
                            "px-4 py-3.5 align-middle first:pl-5 last:pr-5",
                            column.align === "right" && "text-right",
                            column.cellClassName,
                          )}
                        >
                          {column.render(row)}
                        </td>
                      ))}
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}

      {pagination && pagination.total > 0 && !error ? (
        <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="font-mono text-xs text-muted-foreground">
            Showing{" "}
            {pagination.total === 0
              ? 0
              : (pagination.page - 1) * pagination.limit + 1}
            –{Math.min(pagination.page * pagination.limit, pagination.total)} of{" "}
            {pagination.total}
          </p>
          <nav
            aria-label="Pagination"
            className="flex items-center gap-2"
          >
            <span className="font-mono text-xs text-muted-foreground">
              Page {pagination.page} / {Math.max(1, pagination.totalPages)}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              disabled={loading || pagination.page <= 1}
              onClick={() => pagination.onPageChange(pagination.page - 1)}
            >
              <ChevronLeft aria-hidden />
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              disabled={loading || !pagination.hasNext}
              onClick={() => pagination.onPageChange(pagination.page + 1)}
            >
              Next
              <ChevronRight aria-hidden />
            </Button>
          </nav>
        </div>
      ) : null}
    </section>
  );
}
