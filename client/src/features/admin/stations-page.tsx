"use client";

import { useEffect, useState, type FormEvent } from "react";
import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/services/api-client";
import {
  createStation,
  deleteStation,
  listAdminStations,
  updateStation,
} from "@/services/catalog.service";
import type { AdminStation, PageResult } from "@/types/catalog";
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
  StatusBadge,
  TableToolbar,
  ToastStack,
  describeApiError,
  formatDateTime,
  useDebouncedValue,
  useToast,
  type DataTableColumn,
} from "./ui";

const PAGE_SIZE = 10;

type StatusFilter = "all" | "active" | "retired";

interface StationFormErrors {
  code?: string;
  name?: string;
  city?: string;
}

interface StationFormDialogProps {
  mode: "create" | "edit";
  station?: AdminStation;
  onClose: () => void;
  onSaved: (station: AdminStation, mode: "create" | "edit") => void;
  onReload: () => void;
}

function StationFormDialog({
  mode,
  station,
  onClose,
  onSaved,
  onReload,
}: StationFormDialogProps) {
  const isEdit = mode === "edit" && station !== undefined;
  const [code, setCode] = useState(station?.code ?? "");
  const [name, setName] = useState(station?.name ?? "");
  const [city, setCity] = useState(station?.city ?? "");
  const [active, setActive] = useState(station?.active ?? true);
  const [fieldErrors, setFieldErrors] = useState<StationFormErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const nextErrors: StationFormErrors = {};
    const upperCode = code.trim().toUpperCase();
    const trimmedName = name.trim();
    const trimmedCity = city.trim();

    if (!isEdit && !/^[A-Z]{3,5}$/.test(upperCode)) {
      nextErrors.code = "Use 3–5 uppercase letters, for example DAC.";
    }
    if (trimmedName.length === 0) {
      nextErrors.name = "Enter the station name.";
    } else if (trimmedName.length > 120) {
      nextErrors.name = "Keep the name to 120 characters or fewer.";
    }
    if (trimmedCity.length === 0) {
      nextErrors.city = "Enter the city.";
    } else if (trimmedCity.length > 120) {
      nextErrors.city = "Keep the city to 120 characters or fewer.";
    }

    setFieldErrors(nextErrors);
    setGeneralError(null);
    setConflict(false);

    if (Object.keys(nextErrors).length > 0) {
      const firstInvalidId = nextErrors.code
        ? "station-code"
        : nextErrors.name
          ? "station-name"
          : "station-city";
      document.getElementById(firstInvalidId)?.focus();
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit && station) {
        const updated = await updateStation(
          station.id,
          { name: trimmedName, city: trimmedCity, active },
          station.version,
        );
        onSaved(updated, "edit");
      } else {
        const created = await createStation({
          code: upperCode,
          name: trimmedName,
          city: trimmedCity,
          active,
        });
        onSaved(created, "create");
      }
    } catch (cause: unknown) {
      if (cause instanceof ApiError) {
        if (cause.code === "VERSION_CONFLICT") {
          setConflict(true);
          setGeneralError(
            "This station was changed by someone else since you opened it. Reload the list and open it again to see the latest version.",
          );
          return;
        }
        if (cause.code === "CONFLICT") {
          setFieldErrors({
            code:
              cause.details[0]?.message ?? "That station code is already in use.",
          });
          return;
        }
        if (cause.code === "VALIDATION_ERROR") {
          const mapped: StationFormErrors = {};
          for (const detail of cause.details) {
            if (
              detail.path === "code" ||
              detail.path === "name" ||
              detail.path === "city"
            ) {
              mapped[detail.path] = detail.message;
            }
          }
          if (Object.keys(mapped).length > 0) {
            setFieldErrors(mapped);
            return;
          }
        }
        setGeneralError(cause.message || "We couldn't save the station.");
      } else {
        setGeneralError("We couldn't save the station. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? `Edit station ${station.code}` : "New station"}
      description={
        isEdit
          ? "The code is immutable. Update the display details or retire the station."
          : "Stations become available for routes and public search as soon as they are active."
      }
      size="md"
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
            form="station-form"
            disabled={submitting}
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
          >
            {submitting ? <ButtonSpinner /> : null}
            {submitting
              ? "Saving…"
              : isEdit
                ? "Save changes"
                : "Create station"}
          </Button>
        </>
      }
    >
      <form
        id="station-form"
        noValidate
        onSubmit={handleSubmit}
        className="space-y-4"
      >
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
        ) : generalError ? (
          <InlineAlert tone="error">{generalError}</InlineAlert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Field
            id="station-code"
            label="Station code"
            error={fieldErrors.code}
            hint={isEdit ? "Codes can't be changed." : "3–5 uppercase letters."}
          >
            <Input
              id="station-code"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              maxLength={5}
              autoComplete="off"
              spellCheck={false}
              placeholder="DAC"
              disabled={isEdit || submitting}
              data-autofocus={isEdit ? undefined : "true"}
              aria-invalid={fieldErrors.code ? true : undefined}
              aria-describedby={
                fieldErrors.code ? "station-code-error" : "station-code-hint"
              }
              className="font-mono tracking-wide uppercase"
            />
          </Field>
          <Field id="station-name" label="Station name" error={fieldErrors.name}>
            <Input
              id="station-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              autoComplete="off"
              placeholder="Kamalapur"
              disabled={submitting}
              data-autofocus={isEdit ? "true" : undefined}
              aria-invalid={fieldErrors.name ? true : undefined}
              aria-describedby={
                fieldErrors.name ? "station-name-error" : undefined
              }
            />
          </Field>
        </div>

        <Field id="station-city" label="City" error={fieldErrors.city}>
          <Input
            id="station-city"
            value={city}
            onChange={(event) => setCity(event.target.value)}
            maxLength={120}
            autoComplete="off"
            placeholder="Dhaka"
            disabled={submitting}
            aria-invalid={fieldErrors.city ? true : undefined}
            aria-describedby={fieldErrors.city ? "station-city-error" : undefined}
          />
        </Field>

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
              Active station
            </span>
            <span className="block text-xs leading-relaxed text-muted-foreground">
              {isEdit
                ? "Turn off to retire. Retired stations stay on existing routes but are hidden from public search and new routes."
                : "Inactive stations are created retired and are hidden from public search and new routes."}
            </span>
          </span>
        </label>
      </form>
    </Modal>
  );
}

export function AdminStationsPage() {
  const [searchInput, setSearchInput] = useState("");
  const query = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PageResult<AdminStation> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [editor, setEditor] = useState<
    { mode: "create" } | { mode: "edit"; station: AdminStation } | null
  >(null);

  const [deleting, setDeleting] = useState<AdminStation | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [retirePending, setRetirePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteNeedsRetire, setDeleteNeedsRetire] = useState(false);

  const { toasts, push, dismiss } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    listAdminStations(
      {
        page,
        limit: PAGE_SIZE,
        q: query || undefined,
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
        setError(describeApiError(cause, "We couldn't load stations."));
        setLoading(false);
      });

    return () => controller.abort();
  }, [page, query, statusFilter, reloadKey]);

  const rows = data?.items ?? [];
  const meta = data?.meta;
  const filtered = query.length > 0 || statusFilter !== "all";

  function refresh() {
    setReloadKey((key) => key + 1);
  }

  function handleSearchChange(value: string) {
    setSearchInput(value);
    setPage(1);
  }

  function handleStatusChange(value: StatusFilter) {
    setStatusFilter(value);
    setPage(1);
  }

  function clearFilters() {
    setSearchInput("");
    setStatusFilter("all");
    setPage(1);
  }

  function handleSaved(saved: AdminStation, mode: "create" | "edit") {
    setEditor(null);
    push({
      tone: "success",
      title:
        mode === "create"
          ? `Station ${saved.code} created`
          : `Station ${saved.code} updated`,
      description: `${saved.name} · ${saved.city}`,
    });
    if (mode === "create") setPage(1);
    refresh();
  }

  function openDelete(station: AdminStation) {
    setDeleting(station);
    setDeleteError(null);
    setDeleteNeedsRetire(false);
  }

  function closeDelete() {
    if (deletePending || retirePending) return;
    setDeleting(null);
    setDeleteError(null);
    setDeleteNeedsRetire(false);
  }

  async function confirmDelete() {
    if (!deleting || deletePending) return;
    const target = deleting;
    setDeletePending(true);
    setDeleteError(null);
    try {
      await deleteStation(target.id);
      setDeleting(null);
      setDeleteNeedsRetire(false);
      push({
        tone: "success",
        title: `Station ${target.code} deleted`,
        description: "The station was unreferenced and has been removed.",
      });
      if (rows.length === 1 && page > 1) setPage(page - 1);
      else refresh();
    } catch (cause: unknown) {
      if (cause instanceof ApiError && cause.code === "STATION_IN_USE") {
        setDeleteNeedsRetire(target.active);
        setDeleteError(
          target.active
            ? "This station is used by one or more routes, so it cannot be deleted. Retire it instead to keep existing routes intact while hiding it from public search and new routes."
            : "This station is already retired but still referenced by one or more routes, so it cannot be deleted. Its history is preserved.",
        );
      } else {
        setDeleteError(
          describeApiError(cause, "We couldn't delete the station."),
        );
      }
    } finally {
      setDeletePending(false);
    }
  }

  async function retireInstead() {
    if (!deleting || retirePending) return;
    const target = deleting;
    setRetirePending(true);
    setDeleteError(null);
    try {
      const updated = await updateStation(
        target.id,
        { active: false },
        target.version,
      );
      setDeleting(null);
      setDeleteNeedsRetire(false);
      push({
        tone: "success",
        title: `Station ${updated.code} retired`,
        description:
          "Hidden from public search and new routes; existing routes keep working.",
      });
      refresh();
    } catch (cause: unknown) {
      setDeleteError(
        describeApiError(cause, "We couldn't retire the station."),
      );
    } finally {
      setRetirePending(false);
    }
  }

  const columns: DataTableColumn<AdminStation>[] = [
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
      key: "name",
      header: "Name",
      sortValue: (row) => row.name,
      render: (row) => (
        <span className="font-medium text-foreground">{row.name}</span>
      ),
    },
    {
      key: "city",
      header: "City",
      sortValue: (row) => row.city,
      render: (row) => <span className="text-foreground">{row.city}</span>,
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
            onClick={() => setEditor({ mode: "edit", station: row })}
            aria-label={`Edit station ${row.code}`}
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
            aria-label={`Delete station ${row.code}`}
          >
            <Trash2 aria-hidden />
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <AdminPageHeader
        title="Stations"
        description="The stops that routes and public journey search are built from. Codes are unique and never change; retiring keeps history intact."
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Stations" }]}
        actions={
          <Button
            type="button"
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
            onClick={() => setEditor({ mode: "create" })}
          >
            <Plus aria-hidden />
            New station
          </Button>
        }
      />

      <DataTable
        ariaLabel="Stations"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        loading={loading}
        error={error}
        onRetry={refresh}
        initialSort={{ key: "code", direction: "asc" }}
        toolbar={
          <TableToolbar>
            <SearchInput
              value={searchInput}
              onChange={handleSearchChange}
              placeholder="Search code, name, or city…"
              label="Search stations"
            />
            <Select
              value={statusFilter}
              onChange={(event) =>
                handleStatusChange(event.target.value as StatusFilter)
              }
              aria-label="Filter stations by status"
              wrapperClassName="w-full sm:w-40"
              className="h-10"
            >
              <option value="all">All statuses</option>
              <option value="active">Active only</option>
              <option value="retired">Retired only</option>
            </Select>
          </TableToolbar>
        }
        emptyState={
          filtered ? (
            <EmptyState
              compact
              icon={<MapPin aria-hidden className="size-5" />}
              title="No stations match these filters"
              description="No station has that code, name, city, or status. Try a broader search or clear the filters."
              action={
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 rounded-lg"
                  onClick={clearFilters}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<MapPin aria-hidden className="size-5" />}
              title="No stations yet"
              description="Stations are the first thing to create: routes pick their stops from here, and public search lists the active ones. Start with a code such as DAC for Kamalapur."
              action={
                <Button
                  type="button"
                  className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
                  onClick={() => setEditor({ mode: "create" })}
                >
                  <Plus aria-hidden />
                  Create the first station
                </Button>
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

      {editor ? (
        <StationFormDialog
          mode={editor.mode}
          station={editor.mode === "edit" ? editor.station : undefined}
          onClose={() => setEditor(null)}
          onSaved={handleSaved}
          onReload={() => {
            setEditor(null);
            refresh();
            push({
              tone: "info",
              title: "List reloaded",
              description:
                "Open the station again to edit its latest version.",
            });
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        onClose={closeDelete}
        title={deleting ? `Delete station ${deleting.code}?` : "Delete station?"}
        description={
          deleting ? `${deleting.name} · ${deleting.city}` : undefined
        }
        confirmLabel="Delete station"
        destructive
        pending={deletePending}
        error={deleteError}
        onConfirm={confirmDelete}
        alternative={
          deleteNeedsRetire && deleting?.active
            ? {
                label: "Retire station instead",
                onClick: retireInstead,
                pending: retirePending,
                hint: "Retiring sets active to false on the current version, keeps every route reference, and hides the station from public search.",
              }
            : null
        }
      >
        {deleting ? (
          <>
            <p>
              Deleting permanently removes this station from the catalog. If
              any route lists it, the server refuses the delete and you can
              retire it instead.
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
