"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MapPin, Pencil, Plus, Route as RouteIcon, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api-client";
import {
  deleteRoute,
  getAdminRoute,
  listAdminRoutes,
} from "@/services/catalog.service";
import type { PageResult, Route } from "@/types/catalog";
import { cn } from "@/lib/utils";
import { RouteEditorDialog } from "./route-editor";
import {
  ADMIN_PRIMARY_BUTTON,
  AdminPageHeader,
  ConfirmDialog,
  DataTable,
  EmptyState,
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

function stopChain(route: Route): {
  short: string;
  full: string;
  codes: string[];
} {
  const codes = route.stops.map((stop) => stop.station?.code ?? "???");
  const full = codes.join(" → ");
  const short =
    codes.length <= 4
      ? full
      : `${codes.slice(0, 4).join(" → ")} → … (+${codes.length - 4})`;
  return { short, full, codes };
}

export function AdminRoutesPage() {
  const [searchInput, setSearchInput] = useState("");
  const query = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PageResult<Route> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [editor, setEditor] = useState<
    { mode: "create" } | { mode: "edit"; route: Route } | null
  >(null);

  const [deleting, setDeleting] = useState<Route | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const { toasts, push, dismiss } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    listAdminRoutes(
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
        setError(describeApiError(cause, "We couldn't load routes."));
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

  function handleSaved(saved: Route, mode: "create" | "edit") {
    setEditor(null);
    const codes = saved.stops.map((stop) => stop.station?.code ?? "???");
    push({
      tone: "success",
      title:
        mode === "create"
          ? `Route “${saved.name}” created`
          : `Route “${saved.name}” updated`,
      description: `${codes.length} stops · ${saved.totalDistanceKm} km · ${saved.pairs.length} pairs derived`,
    });
    if (mode === "create") setPage(1);
    refresh();
  }

  function openDelete(route: Route) {
    setDeleting(route);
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
      await deleteRoute(target.id);

      // 204 covers both outcomes: a route with schedules is retired, an
      // unreferenced route is hard-deleted. Probe to report the real result.
      let outcome: "retired" | "deleted" | "unknown" = "unknown";
      try {
        await getAdminRoute(target.id);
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
            ? `Route “${target.name}” retired`
            : outcome === "deleted"
              ? `Route “${target.name}” deleted`
              : `Route “${target.name}” removed`,
        description:
          outcome === "retired"
            ? "A schedule references this route, so it was kept with active set to false."
            : outcome === "deleted"
              ? "The route was unreferenced and has been removed from the catalog."
              : "Refresh the list to confirm the route's final state.",
      });
      if (rows.length === 1 && page > 1) setPage(page - 1);
      else refresh();
    } catch (cause: unknown) {
      setDeleteError(describeApiError(cause, "We couldn't delete the route."));
    } finally {
      setDeletePending(false);
    }
  }

  const columns: DataTableColumn<Route>[] = [
    {
      key: "name",
      header: "Route name",
      sortValue: (row) => row.name,
      render: (row) => (
        <span className="font-medium text-foreground">{row.name}</span>
      ),
    },
    {
      key: "chain",
      header: "Stops in order",
      sortValue: (row) => stopChain(row).full,
      render: (row) => {
        const { short, full } = stopChain(row);
        return (
          <span
            title={full}
            className="block max-w-[18rem] truncate font-mono text-xs font-medium text-foreground"
          >
            {short}
          </span>
        );
      },
    },
    {
      key: "stopCount",
      header: "Stops",
      align: "right",
      sortValue: (row) => row.stops.length,
      render: (row) => (
        <span className="font-mono text-sm font-semibold text-foreground">
          {row.stops.length}
        </span>
      ),
    },
    {
      key: "totalDistanceKm",
      header: "Distance",
      align: "right",
      sortValue: (row) => Number(row.totalDistanceKm),
      render: (row) => (
        <span className="font-mono text-xs whitespace-nowrap text-foreground">
          {row.totalDistanceKm}{" "}
          <span className="text-muted-foreground">km</span>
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
            onClick={() => setEditor({ mode: "edit", route: row })}
            aria-label={`Edit route ${row.name}`}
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
            aria-label={`Delete route ${row.name}`}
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
        title="Routes"
        description="Ordered stops with cumulative distances and travel offsets. The server derives every station pair and the total distance, and refuses stop changes once a schedule references the route."
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Routes" }]}
        actions={
          <Button
            type="button"
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
            onClick={() => setEditor({ mode: "create" })}
          >
            <Plus aria-hidden />
            New route
          </Button>
        }
      />

      <DataTable
        ariaLabel="Routes"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        loading={loading}
        error={error}
        onRetry={refresh}
        initialSort={{ key: "name", direction: "asc" }}
        toolbar={
          <TableToolbar>
            <SearchInput
              value={searchInput}
              onChange={handleSearchChange}
              placeholder="Search route name…"
              label="Search routes"
            />
            <Select
              value={statusFilter}
              onChange={(event) =>
                handleStatusChange(event.target.value as StatusFilter)
              }
              aria-label="Filter routes by status"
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
              icon={<RouteIcon aria-hidden className="size-5" />}
              title="No routes match these filters"
              description="No route has that name or status. Try a broader search or clear the filters."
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
              icon={
                <span className="flex items-center gap-1">
                  <RouteIcon aria-hidden className="size-5" />
                </span>
              }
              title="No routes yet"
              description="Routes are built from active stations, so create at least two stations first. Then add stops in travel order with cumulative distances and minute offsets."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Link
                    href="/admin/stations"
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <MapPin aria-hidden className="size-4" />
                    Open stations first
                  </Link>
                  <Button
                    type="button"
                    className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
                    onClick={() => setEditor({ mode: "create" })}
                  >
                    <Plus aria-hidden />
                    New route
                  </Button>
                </div>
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
        <RouteEditorDialog
          key={editor.mode === "edit" ? editor.route.id : "create"}
          mode={editor.mode}
          route={editor.mode === "edit" ? editor.route : undefined}
          onClose={() => setEditor(null)}
          onSaved={handleSaved}
          onReload={() => {
            setEditor(null);
            refresh();
            push({
              tone: "info",
              title: "List reloaded",
              description: "Open the route again to edit its latest version.",
            });
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        onClose={closeDelete}
        title={
          deleting ? `Delete route “${deleting.name}”?` : "Delete route?"
        }
        description={
          deleting
            ? `${deleting.stops.length} stops · ${deleting.totalDistanceKm} km · ${deleting.pairs.length} station pairs`
            : undefined
        }
        confirmLabel="Delete route"
        destructive
        pending={deletePending}
        error={deleteError}
        onConfirm={confirmDelete}
      >
        {deleting ? (
          <>
            <p>
              The server handles schedule history safely: if any schedule
              references this route, it is retired (active set to false) and
              kept so bookings and reports stay intact. Otherwise the route is
              removed permanently.
            </p>
            <p className="font-mono text-xs text-muted-foreground">
              {stopChain(deleting).full}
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
