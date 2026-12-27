"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CreditCard,
  FileText,
  MapPin,
  Route as RouteIcon,
  ScrollText,
  Ticket,
  TrainFront,
  type LucideIcon,
} from "lucide-react";

import {
  listAdminRoutes,
  listAdminStations,
  listAdminTrains,
} from "@/services/catalog.service";
import {
  AdminPageHeader,
  describeApiError,
  ErrorPanel,
} from "./ui";

interface CatalogCount {
  total: number;
  active: number;
}

interface CatalogCounts {
  stations: CatalogCount;
  trains: CatalogCount;
  routes: CatalogCount;
}

interface StatConfig {
  key: keyof CatalogCounts;
  label: string;
  href: string;
  action: string;
  icon: LucideIcon;
}

const STATS: StatConfig[] = [
  {
    key: "stations",
    label: "Stations",
    href: "/admin/stations",
    action: "Manage stations",
    icon: MapPin,
  },
  {
    key: "trains",
    label: "Trains",
    href: "/admin/trains",
    action: "Manage trains",
    icon: TrainFront,
  },
  {
    key: "routes",
    label: "Routes",
    href: "/admin/routes",
    action: "Manage routes",
    icon: RouteIcon,
  },
];

const SOON_MODULES: Array<{ label: string; detail: string; icon: LucideIcon }> = [
  {
    label: "Schedules and fares",
    detail: "Dated departures, per-class fares, publish and cancel.",
    icon: CalendarDays,
  },
  {
    label: "Bookings",
    detail: "Search, inspect, and cancel passenger bookings.",
    icon: Ticket,
  },
  {
    label: "Payments and refunds",
    detail: "SSLCommerz status, reconciliation, and refunds.",
    icon: CreditCard,
  },
  {
    label: "Reports and audit log",
    detail: "Revenue, occupancy, user roles, and the mutation trail.",
    icon: FileText,
  },
];

export function AdminDashboardPage() {
  const [counts, setCounts] = useState<CatalogCounts | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    setError(null);

    Promise.all([
      listAdminStations({ limit: 1 }, controller.signal),
      listAdminStations({ limit: 1, active: true }, controller.signal),
      listAdminTrains({ limit: 1 }, controller.signal),
      listAdminTrains({ limit: 1, active: true }, controller.signal),
      listAdminRoutes({ limit: 1 }, controller.signal),
      listAdminRoutes({ limit: 1, active: true }, controller.signal),
    ])
      .then(([stTotal, stActive, trTotal, trActive, rtTotal, rtActive]) => {
        if (controller.signal.aborted) return;
        setCounts({
          stations: {
            total: stTotal.meta.total ?? 0,
            active: stActive.meta.total ?? 0,
          },
          trains: {
            total: trTotal.meta.total ?? 0,
            active: trActive.meta.total ?? 0,
          },
          routes: {
            total: rtTotal.meta.total ?? 0,
            active: rtActive.meta.total ?? 0,
          },
        });
        setStatus("ready");
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          describeApiError(cause, "We couldn't load the catalog counts."),
        );
        setStatus("error");
      });

    return () => controller.abort();
  }, [reloadKey]);

  return (
    <>
      <AdminPageHeader
        title="Dashboard"
        description="A live view of the catalog that powers search, schedules, and seat maps. Counts are read from the API each time this page opens."
      />

      {status === "error" ? (
        <div className="rounded-2xl border border-border bg-card">
          <ErrorPanel
            message={error ?? "We couldn't load the catalog counts."}
            onRetry={() => setReloadKey((key) => key + 1)}
          />
        </div>
      ) : (
        <>
          <section aria-label="Catalog counts" className="grid gap-4 sm:grid-cols-3">
            {STATS.map((stat) => {
              const Icon = stat.icon;
              const value = counts?.[stat.key];
              return (
                <article
                  key={stat.key}
                  className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-[0_1px_0_rgba(18,26,22,0.03)]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-sm font-medium text-muted-foreground">
                      {stat.label}
                    </h2>
                    <span className="grid size-8 place-items-center rounded-lg bg-secondary text-primary">
                      <Icon aria-hidden className="size-4" />
                    </span>
                  </div>
                  {status === "loading" || !value ? (
                    <div aria-busy="true" className="mt-2 space-y-2">
                      <span className="sr-only">Loading {stat.label}…</span>
                      <span
                        aria-hidden
                        className="block h-9 w-20 animate-pulse rounded-lg bg-muted motion-reduce:animate-none"
                      />
                      <span
                        aria-hidden
                        className="block h-3.5 w-32 animate-pulse rounded-full bg-muted motion-reduce:animate-none"
                      />
                    </div>
                  ) : (
                    <>
                      <p className="mt-1.5 font-mono text-4xl leading-none font-semibold tracking-tight text-foreground">
                        {value.total}
                      </p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        <span className="font-mono font-medium text-foreground">
                          {value.active}
                        </span>{" "}
                        active ·{" "}
                        <span className="font-mono font-medium text-foreground">
                          {Math.max(0, value.total - value.active)}
                        </span>{" "}
                        retired
                      </p>
                    </>
                  )}
                  <Link
                    href={stat.href}
                    className="mt-4 inline-flex items-center gap-1.5 self-start rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                  >
                    {stat.action}
                    <ArrowRight aria-hidden className="size-4" />
                  </Link>
                </article>
              );
            })}
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <section
              aria-labelledby="setup-heading"
              className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_0_rgba(18,26,22,0.03)] sm:p-6"
            >
              <h2
                id="setup-heading"
                className="font-heading text-2xl tracking-tight text-foreground"
              >
                Set up the catalog
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                Follow this order so every reference stays valid and nothing
                has to be reworked later.
              </p>
              <ol className="mt-4 space-y-3">
                <li className="flex gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary font-mono text-xs font-semibold text-secondary-foreground">
                    1
                  </span>
                  <div className="min-w-0 text-sm leading-relaxed">
                    <p className="font-medium text-foreground">
                      Create the stations first
                    </p>
                    <p className="text-muted-foreground">
                      Codes are unique and immutable. Retired stations stay on
                      existing routes but disappear from public search.{" "}
                      <Link
                        href="/admin/stations"
                        className="font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                      >
                        Open stations
                      </Link>
                    </p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary font-mono text-xs font-semibold text-secondary-foreground">
                    2
                  </span>
                  <div className="min-w-0 text-sm leading-relaxed">
                    <p className="font-medium text-foreground">
                      Build routes from ordered stops
                    </p>
                    <p className="text-muted-foreground">
                      Each route needs at least two active stations with
                      non-decreasing distance and times. Pairs are derived by
                      the server.{" "}
                      <Link
                        href="/admin/routes"
                        className="font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                      >
                        Open routes
                      </Link>
                    </p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary font-mono text-xs font-semibold text-secondary-foreground">
                    3
                  </span>
                  <div className="min-w-0 text-sm leading-relaxed">
                    <p className="font-medium text-foreground">
                      Add trains, then coaches and seat stock
                    </p>
                    <p className="text-muted-foreground">
                      A coach&apos;s layout generates its numbered seats. Open
                      a train to manage its coaches.{" "}
                      <Link
                        href="/admin/trains"
                        className="font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                      >
                        Open trains
                      </Link>
                    </p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted font-mono text-xs font-semibold text-muted-foreground">
                    4
                  </span>
                  <div className="min-w-0 text-sm leading-relaxed">
                    <p className="font-medium text-muted-foreground">
                      Schedules and fares{" "}
                      <span className="ml-1 rounded-full bg-muted px-1.5 py-0.5 text-[0.65rem] font-medium text-muted-foreground">
                        Soon
                      </span>
                    </p>
                    <p className="text-muted-foreground">
                      Dated departures tie a train to a route, then lock
                      schedule-dependent coach changes.
                    </p>
                  </div>
                </li>
              </ol>
            </section>

            <section
              aria-labelledby="operations-heading"
              className="rounded-2xl border border-dashed border-border bg-card/60 p-5 sm:p-6"
            >
              <h2
                id="operations-heading"
                className="font-heading text-2xl tracking-tight text-foreground"
              >
                Operations metrics
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                Revenue, bookings, occupancy, and cancellations are not shown
                yet because no booking or payment data exists in this stage.
                They will land with these modules:
              </p>
              <ul className="mt-4 space-y-3">
                {SOON_MODULES.map((module) => {
                  const Icon = module.icon;
                  return (
                    <li key={module.label} className="flex items-start gap-2.5">
                      <Icon
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      />
                      <div className="min-w-0 text-sm leading-relaxed">
                        <p className="font-medium text-foreground">
                          {module.label}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {module.detail}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
                <ScrollText aria-hidden className="size-3.5 shrink-0" />
                Catalog mutations are already written to the audit log in the
                database.
              </p>
            </section>
          </div>
        </>
      )}
    </>
  );
}
