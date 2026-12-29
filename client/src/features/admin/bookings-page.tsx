"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Ticket } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  listAdminBookings,
  type AdminBookingSummary,
} from "@/services/booking.service";
import { SEAT_CLASS_LABELS } from "@/types/catalog";
import type {
  BookingStatus,
  PaymentSummaryStatus,
} from "@/types/booking";
import { formatFare, formatServiceDate, formatTimeDhaka } from "@/features/search/format";
import { cn } from "@/lib/utils";
import {
  AdminPageHeader,
  DataTable,
  EmptyState,
  SearchInput,
  Select,
  TableToolbar,
  describeApiError,
  useDebouncedValue,
  type DataTableColumn,
} from "./ui";

const PAGE_SIZE = 10;

const STATUS_STYLES: Record<BookingStatus, string> = {
  held: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  confirmed: "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  cancelled: "bg-muted text-muted-foreground",
  expired: "bg-destructive/10 text-destructive",
};

function statusBadge(status: BookingStatus) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap capitalize",
        STATUS_STYLES[status],
      )}
    >
      {status}
    </span>
  );
}

export function AdminBookingsPage() {
  const [rows, setRows] = useState<AdminBookingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<{ total: number; totalPages: number; hasNext: boolean } | null>(null);
  const [pnrQuery, setPnrQuery] = useState("");
  const debouncedPnr = useDebouncedValue(pnrQuery);
  const [statusFilter, setStatusFilter] = useState<BookingStatus | "">("");
  const [paymentFilter, setPaymentFilter] = useState<PaymentSummaryStatus | "">("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  useEffect(() => {
    setPage(1);
  }, [debouncedPnr, statusFilter, paymentFilter, fromDate, toDate]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listAdminBookings(
      {
        pnr: debouncedPnr.trim() || undefined,
        status: statusFilter || undefined,
        paymentStatus: paymentFilter || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        page,
        limit: PAGE_SIZE,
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
        setError(describeApiError(cause, "We couldn't load bookings."));
        setRows([]);
        setMeta(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, debouncedPnr, statusFilter, paymentFilter, fromDate, toDate, reloadKey]);

  const columns: DataTableColumn<AdminBookingSummary>[] = [
    {
      key: "pnr",
      header: "PNR",
      sortValue: (row) => row.pnr,
      render: (row) => (
        <span>
          <span className="block font-semibold text-foreground">{row.pnr}</span>
          <span className="block text-xs text-muted-foreground">{row.contact.name}</span>
        </span>
      ),
    },
    {
      key: "journey",
      header: "Journey",
      render: (row) => (
        <span>
          <span className="block font-medium text-foreground">
            {row.journey.trainNumber} · {row.journey.trainName}
          </span>
          <span className="block text-xs text-muted-foreground">
            {row.journey.originCode} {formatTimeDhaka(row.journey.departureTime)} →{" "}
            {row.journey.destinationCode} {formatTimeDhaka(row.journey.arrivalTime)}
          </span>
          <span className="block text-xs text-muted-foreground">
            {formatServiceDate(row.journey.date)} · {SEAT_CLASS_LABELS[row.journey.class]} ·{" "}
            {row.passengerCount} passenger{row.passengerCount === 1 ? "" : "s"}
          </span>
        </span>
      ),
    },
    {
      key: "seats",
      header: "Seats",
      render: (row) => (
        <span className="whitespace-nowrap">{row.seatNumbers.join(", ") || "—"}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => statusBadge(row.status),
    },
    {
      key: "payment",
      header: "Payment",
      render: (row) => (
        <span className="capitalize">{row.paymentStatus.replaceAll("_", " ")}</span>
      ),
    },
    {
      key: "total",
      header: "Total",
      align: "right",
      sortValue: (row) => Number(row.totalFare),
      render: (row) => <span className="tabular-nums">{formatFare(row.totalFare)}</span>,
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (row) => (
        <Link
          href={`/bookings/${row.id}`}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-primary transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          aria-label={`View booking ${row.pnr}`}
        >
          View
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      ),
    },
  ];

  const filtersActive = Boolean(debouncedPnr.trim() || statusFilter || paymentFilter || fromDate || toDate);

  return (
    <>
      <AdminPageHeader
        title="Bookings"
        crumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Bookings" },
        ]}
        description="Every passenger booking, newest first. Open a booking to manage it — admin overrides are reason-required and audit-logged."
      />

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(18,26,22,0.03)]">
        <DataTable
          ariaLabel="All bookings"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          loading={loading}
          error={error}
          onRetry={() => setReloadKey((key) => key + 1)}
          initialSort={{ key: "pnr", direction: "desc" }}
          toolbar={
            <TableToolbar
              actions={
                <span className="text-sm whitespace-nowrap text-muted-foreground" aria-live="polite">
                  {loading ? "Loading…" : `${meta?.total ?? rows.length} bookings`}
                </span>
              }
            >
              <SearchInput
                value={pnrQuery}
                onChange={setPnrQuery}
                placeholder="Search by PNR…"
                label="Search bookings by PNR"
              />
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as BookingStatus | "")}
                wrapperClassName="sm:w-44"
                className="h-10"
              >
                <option value="">All statuses</option>
                <option value="held">Held</option>
                <option value="confirmed">Confirmed</option>
                <option value="cancelled">Cancelled</option>
                <option value="expired">Expired</option>
              </Select>
              <Select
                aria-label="Filter by payment status"
                value={paymentFilter}
                onChange={(event) => setPaymentFilter(event.target.value as PaymentSummaryStatus | "")}
                wrapperClassName="sm:w-48"
                className="h-10"
              >
                <option value="">All payments</option>
                <option value="pending">Pending</option>
                <option value="paid">Paid</option>
                <option value="refund_pending">Refund pending</option>
                <option value="refunded">Refunded</option>
                <option value="partially_refunded">Partially refunded</option>
              </Select>
              <Input
                type="date"
                aria-label="Booked from date"
                value={fromDate}
                onChange={(event) => setFromDate(event.target.value)}
                className="h-10 [color-scheme:light] sm:w-40"
              />
              <Input
                type="date"
                aria-label="Booked to date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(event) => setToDate(event.target.value)}
                className="h-10 [color-scheme:light] sm:w-40"
              />
            </TableToolbar>
          }
          emptyState={
            filtersActive ? (
              <EmptyState
                icon={<Ticket aria-hidden className="size-5" />}
                title="No bookings match those filters"
                description="Try a different PNR, status, payment state, or date range — or clear the filters to see every booking."
                action={
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 rounded-lg"
                    onClick={() => {
                      setPnrQuery("");
                      setStatusFilter("");
                      setPaymentFilter("");
                      setFromDate("");
                      setToDate("");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={<Ticket aria-hidden className="size-5" />}
                title="No bookings yet"
                description="Passenger holds and confirmed bookings will appear here as soon as someone books a seat."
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
    </>
  );
}
