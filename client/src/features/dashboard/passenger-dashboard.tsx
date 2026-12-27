"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  Mail,
  ShieldCheck,
  Ticket,
  TrainFront,
  UserRound,
} from "lucide-react";

import {
  getFirstName,
  getInitials,
  getRoleLabel,
} from "@/features/auth/roles";
import { useAuthSession } from "@/services/auth.service";

const MEMBER_SINCE_FORMAT = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

function formatMemberSince(value: unknown): string {
  if (!value) return "—";
  const date = new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return "—";
  return MEMBER_SINCE_FORMAT.format(date);
}

export function PassengerDashboard() {
  const router = useRouter();
  const { data: session, isPending } = useAuthSession();
  const user = session?.user ?? null;

  // The API is the source of truth for protected data; until this session
  // exists, send the visitor to sign in and come back to the dashboard.
  useEffect(() => {
    if (!isPending && !user) {
      router.replace("/login?next=%2Fdashboard");
    }
  }, [isPending, router, user]);

  if (isPending || !user) {
    return (
      <main
        id="main-content"
        aria-busy="true"
        className="mx-auto w-full max-w-5xl px-4 pt-28 pb-20 sm:px-6 sm:pt-32 lg:px-8"
      >
        <p role="status" className="sr-only">
          {isPending
            ? "Checking your session…"
            : "Redirecting to sign in…"}
        </p>
        <div
          aria-hidden
          className="animate-pulse space-y-4 motion-reduce:animate-none"
        >
          <div className="h-4 w-36 rounded-full bg-muted" />
          <div className="h-11 w-80 max-w-full rounded-lg bg-muted" />
          <div className="h-4 w-72 max-w-full rounded-full bg-muted" />
          <div className="mt-10 grid gap-6 lg:grid-cols-2">
            <div className="h-52 rounded-xl bg-muted" />
            <div className="h-52 rounded-xl bg-muted" />
          </div>
        </div>
      </main>
    );
  }

  const displayName = user.name?.trim() || "Passenger";
  const firstName = getFirstName(user.name);
  const roleLabel = getRoleLabel(user);
  const initials = getInitials(user.name);
  const memberSince = formatMemberSince(user.createdAt);

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-5xl px-4 pt-28 pb-20 sm:px-6 sm:pt-32 lg:px-8"
    >
      <section aria-labelledby="dashboard-heading">
        <div className="flex flex-col gap-6 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">
              Passenger dashboard
            </p>
            <h1
              id="dashboard-heading"
              className="mt-1 font-heading text-4xl leading-[1.05] tracking-tight text-foreground sm:text-5xl"
            >
              Welcome aboard, {firstName}.
            </h1>
            <p className="mt-3 max-w-lg text-[0.95rem] leading-relaxed text-muted-foreground">
              Your upcoming journeys, e-tickets, and account details in one
              place.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold tracking-wide text-primary-foreground"
            >
              {initials}
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-semibold text-foreground">
                {displayName}
              </span>
              <span className="block truncate text-xs font-medium text-muted-foreground">
                {roleLabel} account
              </span>
            </span>
          </div>
        </div>
      </section>

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section aria-labelledby="upcoming-heading">
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="upcoming-heading"
              className="font-heading text-2xl tracking-tight text-foreground sm:text-3xl"
            >
              Upcoming journeys
            </h2>
            <span className="font-mono text-xs text-muted-foreground">
              0 booked
            </span>
          </div>

          <div className="mt-4 rounded-xl border border-dashed border-border bg-card/60 px-6 py-10 sm:px-8">
            <span className="grid size-11 place-items-center rounded-full bg-secondary text-primary">
              <TrainFront aria-hidden className="size-5" />
            </span>
            <h3 className="mt-5 font-heading text-2xl tracking-tight text-foreground">
              No journeys yet
            </h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
              When you book a train, your departure time, seats, and PNR will
              appear here so you can pay, download your e-ticket, or cancel.
              Seats are held for ten minutes while you check out.
            </p>
            <Link
              href="/#journey-search"
              className="mt-6 inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              <Ticket aria-hidden className="size-4" />
              Find a train
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
        </section>

        <section aria-labelledby="account-heading">
          <h2
            id="account-heading"
            className="font-heading text-2xl tracking-tight text-foreground sm:text-3xl"
          >
            Account details
          </h2>

          <dl className="mt-4 divide-y divide-border border-y border-border">
            <div className="flex items-start justify-between gap-4 py-3.5">
              <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                <UserRound aria-hidden className="size-4 shrink-0" />
                Full name
              </dt>
              <dd className="text-right text-sm font-medium break-words text-foreground">
                {displayName}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3.5">
              <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                <Mail aria-hidden className="size-4 shrink-0" />
                Email
              </dt>
              <dd className="text-right text-sm font-medium break-all text-foreground">
                {user.email}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3.5">
              <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                <ShieldCheck aria-hidden className="size-4 shrink-0" />
                Role
              </dt>
              <dd className="text-right text-sm font-medium text-foreground">
                {roleLabel}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3.5">
              <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                <CalendarDays aria-hidden className="size-4 shrink-0" />
                Member since
              </dt>
              <dd className="text-right font-mono text-sm font-medium text-foreground">
                {memberSince}
              </dd>
            </div>
          </dl>

          <Link
            href="/profile"
            className="mt-4 inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            View profile
            <ArrowRight aria-hidden className="size-4" />
          </Link>

          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            New accounts start as passengers. Staff roles are assigned later by
            an administrator.
          </p>
        </section>
      </div>
    </main>
  );
}
