"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  IdCard,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { getInitials, ROLE_LABELS } from "@/features/auth/roles";
import { ApiError } from "@/services/api-client";
import { useAuthSession } from "@/services/auth.service";
import { getCurrentProfile } from "@/services/profile.service";
import type { MeProfile } from "@/types/catalog";

const MEMBER_SINCE_FORMAT = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return MEMBER_SINCE_FORMAT.format(date);
}

type LoadStatus = "idle" | "loading" | "ready" | "error";

export function ProfileView() {
  const router = useRouter();
  const { data: session, isPending } = useAuthSession();
  const userId = session?.user?.id ?? null;

  const [profile, setProfile] = useState<MeProfile | null>(null);
  const [status, setStatus] = useState<LoadStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Same session gate as the passenger dashboard: no session cookie means
  // the visitor is sent to sign in and returned to /profile afterwards.
  useEffect(() => {
    if (!isPending && !userId) {
      router.replace("/login?next=%2Fprofile");
    }
  }, [isPending, router, userId]);

  // The profile itself comes from GET /api/v1/me so the role shown here is
  // read from the database, never guessed from client state.
  useEffect(() => {
    if (isPending || !userId) return;
    const controller = new AbortController();
    setStatus("loading");
    setError(null);

    getCurrentProfile(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setProfile(data);
        setStatus("ready");
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          cause instanceof ApiError
            ? cause.message
            : "We couldn't load your profile right now.",
        );
        setStatus("error");
      });

    return () => controller.abort();
  }, [isPending, userId, reloadKey]);

  if (isPending || !userId || status === "idle" || status === "loading") {
    const waitingForSession = isPending || !userId;
    return (
      <main
        id="main-content"
        aria-busy="true"
        className="mx-auto w-full max-w-5xl px-4 pt-28 pb-20 sm:px-6 sm:pt-32 lg:px-8"
      >
        <p role="status" className="sr-only">
          {waitingForSession ? "Checking your session…" : "Loading your profile…"}
        </p>
        <div
          aria-hidden
          className="animate-pulse space-y-4 motion-reduce:animate-none"
        >
          <div className="h-4 w-32 rounded-full bg-muted" />
          <div className="h-11 w-64 max-w-full rounded-lg bg-muted" />
          <div className="h-4 w-80 max-w-full rounded-full bg-muted" />
          <div className="mt-8 h-24 rounded-2xl bg-muted" />
          <div className="h-72 rounded-2xl bg-muted" />
        </div>
      </main>
    );
  }

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-5xl px-4 pt-28 pb-20 sm:px-6 sm:pt-32 lg:px-8"
    >
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <ol className="flex items-center gap-2">
          <li>
            <Link
              href="/dashboard"
              className="rounded-sm transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              Dashboard
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="font-medium text-foreground">
            Profile
          </li>
        </ol>
      </nav>

      <header className="mt-5 border-b border-border pb-8">
        <p className="text-sm font-medium text-muted-foreground">
          Account profile
        </p>
        <h1 className="mt-1 font-heading text-4xl leading-[1.05] tracking-tight text-foreground sm:text-5xl">
          Your details on file.
        </h1>
        <p className="mt-3 max-w-xl text-[0.95rem] leading-relaxed text-muted-foreground">
          Read straight from your account record, including the role the server
          uses to gate passenger, operator, and admin areas.
        </p>
      </header>

      {status === "error" ? (
        <div
          role="alert"
          className="mt-8 flex flex-col gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 px-5 py-4 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-start gap-2.5">
            <AlertCircle
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-destructive"
            />
            <span>
              <span className="block font-semibold text-destructive">
                Couldn&apos;t load your profile.
              </span>
              {error ?? "Please try again."}
            </span>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setReloadKey((key) => key + 1)}
            className="self-start rounded-lg sm:self-auto"
          >
            <RefreshCw aria-hidden />
            Retry
          </Button>
        </div>
      ) : null}

      {status === "ready" && profile ? (
        <div className="mt-8 space-y-6">
          <section
            aria-label="Profile summary"
            className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 shadow-[0_1px_0_rgba(18,26,22,0.03)] sm:flex-row sm:items-center sm:justify-between sm:p-6"
          >
            <div className="flex min-w-0 items-center gap-4">
              <span
                aria-hidden
                className="grid size-14 shrink-0 place-items-center rounded-full bg-primary text-base font-semibold tracking-wide text-primary-foreground"
              >
                {getInitials(profile.name ?? profile.email)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-lg font-semibold text-foreground">
                  {profile.name?.trim() || "Unnamed account"}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {profile.email}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={
                  profile.role === "admin"
                    ? "inline-flex items-center gap-1.5 rounded-full bg-signal/15 px-3 py-1 text-xs font-semibold text-accent-foreground ring-1 ring-signal/35 ring-inset"
                    : "inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground ring-1 ring-border ring-inset"
                }
              >
                <ShieldCheck aria-hidden className="size-3.5" />
                {ROLE_LABELS[profile.role]}
              </span>
              {profile.role === "admin" ? (
                <Link
                  href="/admin"
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  Open admin
                  <ArrowRight aria-hidden className="size-3.5" />
                </Link>
              ) : null}
            </div>
          </section>

          <section
            aria-labelledby="profile-details-heading"
            className="rounded-2xl border border-border bg-card p-5 shadow-[0_1px_0_rgba(18,26,22,0.03)] sm:p-6"
          >
            <h2
              id="profile-details-heading"
              className="font-heading text-2xl tracking-tight text-foreground"
            >
              Account details
            </h2>
            <dl className="mt-3 divide-y divide-border border-t border-border">
              <div className="flex flex-col gap-1 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                  <UserRound aria-hidden className="size-4 shrink-0" />
                  Full name
                </dt>
                <dd className="text-sm font-medium break-words text-foreground sm:text-right">
                  {profile.name?.trim() || "—"}
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Mail aria-hidden className="size-4 shrink-0" />
                  Email address
                </dt>
                <dd className="flex flex-wrap items-center gap-2 text-sm font-medium break-all text-foreground sm:justify-end sm:text-right">
                  <span>{profile.email}</span>
                  {profile.emailVerified ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                      <BadgeCheck aria-hidden className="size-3.5" />
                      Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                      Not verified
                    </span>
                  )}
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ShieldCheck aria-hidden className="size-4 shrink-0" />
                  Role
                </dt>
                <dd className="text-sm font-medium text-foreground sm:text-right">
                  {ROLE_LABELS[profile.role]}
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CalendarDays aria-hidden className="size-4 shrink-0" />
                  Member since
                </dt>
                <dd className="font-mono text-sm font-medium text-foreground sm:text-right">
                  {formatDate(profile.createdAt)}
                </dd>
              </div>
              <div className="flex flex-col gap-1 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                <dt className="flex items-center gap-2 text-sm text-muted-foreground">
                  <IdCard aria-hidden className="size-4 shrink-0" />
                  Account ID
                </dt>
                <dd className="font-mono text-xs break-all text-foreground sm:text-right sm:text-sm">
                  {profile.id}
                </dd>
              </div>
            </dl>

            <div className="mt-5 rounded-xl border border-dashed border-border bg-background/60 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
              Profile editing and password changes are not enabled in this
              release. Your role is assigned by an administrator and always read
              from the server when this page loads.
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
