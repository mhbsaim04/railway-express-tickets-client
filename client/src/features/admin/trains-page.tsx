"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Armchair, Pencil, Plus, TrainFront, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/services/api-client";
import {
  createTrain,
  deleteTrain,
  listAdminTrains,
  updateTrain,
} from "@/services/catalog.service";
import type { PageResult, Train } from "@/types/catalog";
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

interface TrainFormErrors {
  number?: string;
  name?: string;
  operator?: string;
}

interface TrainFormDialogProps {
  mode: "create" | "edit";
  train?: Train;
  onClose: () => void;
  onSaved: (train: Train, mode: "create" | "edit") => void;
  onReload: () => void;
}

function TrainFormDialog({
  mode,
  train,
  onClose,
  onSaved,
  onReload,
}: TrainFormDialogProps) {
  const isEdit = mode === "edit" && train !== undefined;
  const [number, setNumber] = useState(train?.number ?? "");
  const [name, setName] = useState(train?.name ?? "");
  const [operator, setOperator] = useState(train?.operator ?? "");
  const [active, setActive] = useState(train?.active ?? true);
  const [fieldErrors, setFieldErrors] = useState<TrainFormErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const nextErrors: TrainFormErrors = {};
    const trimmedNumber = number.trim();
    const trimmedName = name.trim();
    const trimmedOperator = operator.trim();

    if (!isEdit) {
      if (trimmedNumber.length === 0) {
        nextErrors.number = "Enter the train number.";
      } else if (trimmedNumber.length > 20) {
        nextErrors.number = "Keep the number to 20 characters or fewer.";
      }
    }
    if (trimmedName.length === 0) {
      nextErrors.name = "Enter the train name.";
    } else if (trimmedName.length > 120) {
      nextErrors.name = "Keep the name to 120 characters or fewer.";
    }
    if (trimmedOperator.length === 0) {
      nextErrors.operator = "Enter the operator.";
    } else if (trimmedOperator.length > 120) {
      nextErrors.operator = "Keep the operator to 120 characters or fewer.";
    }

    setFieldErrors(nextErrors);
    setGeneralError(null);
    setConflict(false);

    if (Object.keys(nextErrors).length > 0) {
      const firstInvalidId = nextErrors.number
        ? "train-number"
        : nextErrors.name
          ? "train-name"
          : "train-operator";
      document.getElementById(firstInvalidId)?.focus();
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit && train) {
        const updated = await updateTrain(
          train.id,
          { name: trimmedName, operator: trimmedOperator, active },
          train.version,
        );
        onSaved(updated, "edit");
      } else {
        const created = await createTrain({
          number: trimmedNumber,
          name: trimmedName,
          operator: trimmedOperator,
        });
        onSaved(created, "create");
      }
    } catch (cause: unknown) {
      if (cause instanceof ApiError) {
        if (cause.code === "VERSION_CONFLICT") {
          setConflict(true);
          setGeneralError(
            "This train was changed by someone else since you opened it. Reload the list and open it again to see the latest version.",
          );
          return;
        }
        if (cause.code === "CONFLICT") {
          setFieldErrors({
            number:
              cause.details[0]?.message ?? "That train number is already in use.",
          });
          document.getElementById("train-number")?.focus();
          return;
        }
        if (cause.code === "VALIDATION_ERROR") {
          const mapped: TrainFormErrors = {};
          for (const detail of cause.details) {
            if (
              detail.path === "number" ||
              detail.path === "name" ||
              detail.path === "operator"
            ) {
              mapped[detail.path] = detail.message;
            }
          }
          if (Object.keys(mapped).length > 0) {
            setFieldErrors(mapped);
            return;
          }
        }
        setGeneralError(cause.message || "We couldn't save the train.");
      } else {
        setGeneralError("We couldn't save the train. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? `Edit train ${train.number}` : "New train"}
      description={
        isEdit
          ? "The train number is immutable. Update the display details or retire the train."
          : "Create the train first, then open it to add coaches and generate seat stock."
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
            form="train-form"
            disabled={submitting}
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
          >
            {submitting ? <ButtonSpinner /> : null}
            {submitting
              ? "Saving…"
              : isEdit
                ? "Save changes"
                : "Create train"}
          </Button>
        </>
      }
    >
      <form
        id="train-form"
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

        <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
          <Field
            id="train-number"
            label="Train number"
            error={fieldErrors.number}
            hint={isEdit ? "Numbers can't be changed." : "For example 701."}
          >
            <Input
              id="train-number"
              value={number}
              onChange={(event) => setNumber(event.target.value)}
              maxLength={20}
              autoComplete="off"
              spellCheck={false}
              placeholder="701"
              disabled={isEdit || submitting}
              data-autofocus={isEdit ? undefined : "true"}
              aria-invalid={fieldErrors.number ? true : undefined}
              aria-describedby={
                fieldErrors.number ? "train-number-error" : "train-number-hint"
              }
              className="font-mono tracking-wide"
            />
          </Field>
          <Field id="train-name" label="Train name" error={fieldErrors.name}>
            <Input
              id="train-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              autoComplete="off"
              placeholder="Subarna Express"
              disabled={submitting}
              data-autofocus={isEdit ? "true" : undefined}
              aria-invalid={fieldErrors.name ? true : undefined}
              aria-describedby={fieldErrors.name ? "train-name-error" : undefined}
            />
          </Field>
        </div>

        <Field id="train-operator" label="Operator" error={fieldErrors.operator}>
          <Input
            id="train-operator"
            value={operator}
            onChange={(event) => setOperator(event.target.value)}
            maxLength={120}
            autoComplete="off"
            placeholder="Bangladesh Railway"
            disabled={submitting}
            aria-invalid={fieldErrors.operator ? true : undefined}
            aria-describedby={
              fieldErrors.operator ? "train-operator-error" : undefined
            }
          />
        </Field>

        {isEdit ? (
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
                Active train
              </span>
              <span className="block text-xs leading-relaxed text-muted-foreground">
                Turn off to retire. A retired train keeps its coaches and
                schedule history but cannot receive new coaches.
              </span>
            </span>
          </label>
        ) : null}
      </form>
    </Modal>
  );
}

export function AdminTrainsPage() {
  const [searchInput, setSearchInput] = useState("");
  const query = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PageResult<Train> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [editor, setEditor] = useState<
    { mode: "create" } | { mode: "edit"; train: Train } | null
  >(null);

  const [deleting, setDeleting] = useState<Train | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [retirePending, setRetirePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteNeedsRetire, setDeleteNeedsRetire] = useState(false);

  const { toasts, push, dismiss } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    listAdminTrains(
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
        setError(describeApiError(cause, "We couldn't load trains."));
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

  function handleSaved(saved: Train, mode: "create" | "edit") {
    setEditor(null);
    push({
      tone: "success",
      title:
        mode === "create"
          ? `Train ${saved.number} created`
          : `Train ${saved.number} updated`,
      description: `${saved.name} · ${saved.operator || "No operator"}`,
    });
    if (mode === "create") setPage(1);
    refresh();
  }

  function openDelete(train: Train) {
    setDeleting(train);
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
      await deleteTrain(target.id);
      setDeleting(null);
      setDeleteNeedsRetire(false);
      push({
        tone: "success",
        title: `Train ${target.number} deleted`,
        description: "The train was unreferenced and has been removed.",
      });
      if (rows.length === 1 && page > 1) setPage(page - 1);
      else refresh();
    } catch (cause: unknown) {
      if (cause instanceof ApiError && cause.code === "TRAIN_IN_USE") {
        setDeleteNeedsRetire(target.active);
        setDeleteError(
          target.active
            ? "This train is referenced by one or more coaches or schedules, so it cannot be deleted. Retire it instead to keep its coaches and history intact while removing it from new schedules."
            : "This train is already retired but still has coaches or schedules, so it cannot be deleted. Its history is preserved.",
        );
      } else {
        setDeleteError(describeApiError(cause, "We couldn't delete the train."));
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
      const updated = await updateTrain(
        target.id,
        { active: false },
        target.version,
      );
      setDeleting(null);
      setDeleteNeedsRetire(false);
      push({
        tone: "success",
        title: `Train ${updated.number} retired`,
        description:
          "Existing coaches and schedules keep working; new coaches are blocked.",
      });
      refresh();
    } catch (cause: unknown) {
      setDeleteError(describeApiError(cause, "We couldn't retire the train."));
    } finally {
      setRetirePending(false);
    }
  }

  const columns: DataTableColumn<Train>[] = [
    {
      key: "number",
      header: "Number",
      sortValue: (row) => row.number,
      render: (row) => (
        <span className="font-mono text-sm font-semibold tracking-wide text-foreground">
          {row.number}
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
      key: "operator",
      header: "Operator",
      sortValue: (row) => row.operator,
      render: (row) =>
        row.operator ? (
          <span className="text-foreground">{row.operator}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "coaches",
      header: "Coaches",
      align: "right",
      sortValue: (row) => row.activeCoachCount ?? 0,
      render: (row) => (
        <span className="font-mono text-xs whitespace-nowrap text-muted-foreground">
          <span className="font-semibold text-foreground">
            {row.activeCoachCount ?? 0}
          </span>{" "}
          active / {row.coachCount ?? 0}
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
          <Link
            href={`/admin/trains/${row.id}/coaches`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label={`Manage coaches for train ${row.number}`}
          >
            <Armchair aria-hidden className="size-3.5" />
            Coaches
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 rounded-lg"
            onClick={() => setEditor({ mode: "edit", train: row })}
            aria-label={`Edit train ${row.number}`}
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
            aria-label={`Delete train ${row.number}`}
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
        title="Trains"
        description="Locomotive stock that coaches and schedules hang from. Train numbers are unique and never change; add coaches from a train's own page."
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Trains" }]}
        actions={
          <Button
            type="button"
            className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
            onClick={() => setEditor({ mode: "create" })}
          >
            <Plus aria-hidden />
            New train
          </Button>
        }
      />

      <DataTable
        ariaLabel="Trains"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        loading={loading}
        error={error}
        onRetry={refresh}
        initialSort={{ key: "number", direction: "asc" }}
        toolbar={
          <TableToolbar>
            <SearchInput
              value={searchInput}
              onChange={handleSearchChange}
              placeholder="Search number, name, or operator…"
              label="Search trains"
            />
            <Select
              value={statusFilter}
              onChange={(event) =>
                handleStatusChange(event.target.value as StatusFilter)
              }
              aria-label="Filter trains by status"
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
              icon={<TrainFront aria-hidden className="size-5" />}
              title="No trains match these filters"
              description="No train has that number, name, operator, or status. Try a broader search or clear the filters."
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
              icon={<TrainFront aria-hidden className="size-5" />}
              title="No trains yet"
              description="Create a train first, then add coaches to it. Each coach's layout generates its numbered seats before schedules are attached."
              action={
                <Button
                  type="button"
                  className={cn("h-10", ADMIN_PRIMARY_BUTTON)}
                  onClick={() => setEditor({ mode: "create" })}
                >
                  <Plus aria-hidden />
                  Create the first train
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
        <TrainFormDialog
          mode={editor.mode}
          train={editor.mode === "edit" ? editor.train : undefined}
          onClose={() => setEditor(null)}
          onSaved={handleSaved}
          onReload={() => {
            setEditor(null);
            refresh();
            push({
              tone: "info",
              title: "List reloaded",
              description: "Open the train again to edit its latest version.",
            });
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        onClose={closeDelete}
        title={deleting ? `Delete train ${deleting.number}?` : "Delete train?"}
        description={
          deleting ? `${deleting.name} · ${deleting.operator || "No operator"}` : undefined
        }
        confirmLabel="Delete train"
        destructive
        pending={deletePending}
        error={deleteError}
        onConfirm={confirmDelete}
        alternative={
          deleteNeedsRetire && deleting?.active
            ? {
                label: "Retire train instead",
                onClick: retireInstead,
                pending: retirePending,
                hint: "Retiring sets active to false on the current version, keeps every coach and schedule reference, and blocks new coaches.",
              }
            : null
        }
      >
        {deleting ? (
          <>
            <p>
              Deleting permanently removes this train and is only allowed when
              no coach or schedule references it. If anything references it,
              the server refuses the delete and you can retire it instead.
            </p>
            <p className="text-xs text-muted-foreground">
              {deleting.coachCount ?? 0} coach
              {(deleting.coachCount ?? 0) === 1 ? "" : "es"} on file · Version{" "}
              {deleting.version} · last updated{" "}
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
