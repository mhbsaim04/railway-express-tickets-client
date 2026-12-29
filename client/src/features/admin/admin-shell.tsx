"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Route as RouteIcon,
  ScrollText,
  ShieldCheck,
  Ticket,
  TrainFront,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { getInitials } from "@/features/auth/roles";
import { ApiError } from "@/services/api-client";
import { signOutCurrentUser, useAuthSession } from "@/services/auth.service";
import { getCurrentProfile } from "@/services/profile.service";
import { cn } from "@/lib/utils";
import { ButtonSpinner, describeApiError, ErrorPanel } from "./ui";

interface NavLinkItem {
  label: string;
  href: string;
  icon: LucideIcon;
  soon?: false;
}

interface NavSoonItem {
  label: string;
  icon: LucideIcon;
  soon: true;
}

type NavItem = NavLinkItem | NavSoonItem;

interface NavSection {
  heading: string;
  items: NavItem[];
}

// Catalog items are live; the remaining sections unlock with the operations,
// payments, reporting, and audit stages and are shown as unavailable rather
// than as dead links.
const NAV_SECTIONS: NavSection[] = [
  {
    heading: "Overview",
    items: [{ label: "Dashboard", href: "/admin", icon: LayoutDashboard }],
  },
  {
    heading: "Catalog",
    items: [
      { label: "Stations", href: "/admin/stations", icon: MapPin },
      { label: "Trains", href: "/admin/trains", icon: TrainFront },
      { label: "Routes", href: "/admin/routes", icon: RouteIcon },
      { label: "Schedules", href: "/admin/schedules", icon: CalendarDays },
    ],
  },
  {
    heading: "Operations",
    items: [
      { label: "Bookings", href: "/admin/bookings", icon: Ticket },
      { label: "Payments", icon: CreditCard, soon: true },
    ],
  },
  {
    heading: "Administration",
    items: [
      { label: "Reports", icon: FileText, soon: true },
      { label: "Users", icon: Users, soon: true },
      { label: "Audit log", icon: ScrollText, soon: true },
    ],
  },
];

function isItemActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function GuardScreen({
  statusText,
  error,
  onRetry,
}: {
  statusText: string;
  error?: string | null;
  onRetry?: () => void;
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-[0_1px_0_rgba(18,26,22,0.03)]">
        {error ? (
          <ErrorPanel message={error} onRetry={onRetry} />
        ) : (
          <div aria-busy="true" className="text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-full bg-secondary text-primary">
              <ShieldCheck aria-hidden className="size-5" />
            </span>
            <p className="mt-4 text-sm font-medium text-foreground">
              Verifying admin access…
            </p>
            <p role="status" className="mt-1 text-sm text-muted-foreground">
              {statusText}
            </p>
            <div
              aria-hidden
              className="mx-auto mt-5 h-1.5 w-40 animate-pulse rounded-full bg-muted motion-reduce:animate-none"
            />
          </div>
        )}
      </div>
    </div>
  );
}

interface SidebarContentProps {
  pathname: string;
  displayName: string;
  email: string;
  initials: string;
  signingOut: boolean;
  onSignOut: () => void;
  onNavigate?: () => void;
}

function SidebarContent({
  pathname,
  displayName,
  email,
  initials,
  signingOut,
  onSignOut,
  onNavigate,
}: SidebarContentProps) {
  return (
    <>
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4">
        <Link
          href="/admin"
          onClick={onNavigate}
          aria-label="Railway Express admin dashboard"
          className="flex min-w-0 items-center gap-2.5 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <TrainFront aria-hidden className="size-4.5" />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-heading text-lg font-normal tracking-tight text-sidebar-foreground">
              Railway Express
            </span>
            <span className="block truncate text-[0.7rem] font-medium text-muted-foreground">
              Admin workspace
            </span>
          </span>
        </Link>
      </div>

      <nav
        aria-label="Admin"
        className="min-h-0 flex-1 overflow-y-auto px-3 py-4"
      >
        {NAV_SECTIONS.map((section) => (
          <div key={section.heading} className="mb-5 last:mb-0">
            <p className="px-2.5 pb-1.5 text-[0.7rem] font-semibold text-muted-foreground">
              {section.heading}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                if (item.soon) {
                  return (
                    <li key={item.label}>
                      <span
                        aria-disabled="true"
                        className="flex h-9 items-center justify-between gap-2 rounded-lg px-2.5 text-sm text-muted-foreground/75"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <Icon aria-hidden className="size-4 shrink-0" />
                          {item.label}
                        </span>
                        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[0.65rem] font-medium text-muted-foreground">
                          Soon
                        </span>
                      </span>
                    </li>
                  );
                }
                const active = isItemActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        active
                          ? "bg-sidebar-accent text-sidebar-accent-foreground"
                          : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                      )}
                    >
                      {active ? (
                        <span
                          aria-hidden
                          className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-signal"
                        />
                      ) : null}
                      <Icon aria-hidden className="size-4 shrink-0" />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-sidebar-border px-3 py-3">
        <div className="flex items-center gap-2.5 rounded-xl bg-sidebar-accent/60 px-2.5 py-2">
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold tracking-wide text-primary-foreground"
          >
            {initials}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-semibold text-sidebar-foreground">
              {displayName}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {email}
            </span>
          </span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <Link
            href="/"
            onClick={onNavigate}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ArrowLeft aria-hidden className="size-4" />
            Back to site
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onSignOut}
            disabled={signingOut}
            className="h-9 rounded-lg px-2.5 text-muted-foreground hover:text-foreground"
          >
            {signingOut ? <ButtonSpinner /> : <LogOut aria-hidden />}
            {signingOut ? "Signing out…" : "Sign out"}
          </Button>
        </div>
      </div>
    </>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const { data: session, isPending } = useAuthSession();
  const sessionUser = session?.user ?? null;
  const sessionUserId = sessionUser?.id ?? null;

  const [profileRole, setProfileRole] = useState<string | null>(null);
  const [guardError, setGuardError] = useState<string | null>(null);
  const [guardMessage, setGuardMessage] = useState("Checking your session…");
  const [reloadKey, setReloadKey] = useState(0);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);
  const closeDrawerRef = useRef<HTMLButtonElement>(null);

  // Verify admin access against GET /api/v1/me, which reads users.role from
  // the database. A user promoted while signed in is let in; a demoted admin
  // or a passenger is sent back to the passenger dashboard.
  useEffect(() => {
    if (isPending) return;

    if (!sessionUserId) {
      if (!signingOutRef.current) {
        const next = encodeURIComponent(pathnameRef.current);
        router.replace(`/login?next=${next}`);
      }
      return;
    }

    const controller = new AbortController();
    setGuardError(null);
    setGuardMessage("Checking your session…");

    getCurrentProfile(controller.signal)
      .then((profile) => {
        if (controller.signal.aborted) return;
        if (profile.role !== "admin") {
          setGuardMessage(
            "You don't have access to the admin area. Taking you to your dashboard…",
          );
          router.replace("/dashboard");
          return;
        }
        setProfileRole(profile.role);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) {
          const next = encodeURIComponent(pathnameRef.current);
          router.replace(`/login?next=${next}`);
          return;
        }
        setGuardError(
          describeApiError(
            cause,
            "We couldn't verify your admin access. Please try again.",
          ),
        );
      });

    return () => controller.abort();
  }, [isPending, sessionUserId, reloadKey, router]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeDrawerRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen]);

  async function handleSignOut() {
    if (signingOut) return;
    signingOutRef.current = true;
    setSigningOut(true);
    const result = await signOutCurrentUser();
    if (!result.ok) {
      signingOutRef.current = false;
      setSigningOut(false);
      setGuardError(result.error.message);
      return;
    }
    setDrawerOpen(false);
    router.replace("/");
    router.refresh();
  }

  const displayName = sessionUser?.name?.trim() || "Administrator";
  const email = sessionUser?.email ?? "";
  const initials = getInitials(sessionUser?.name ?? displayName);

  if (isPending || (!profileRole && !guardError && sessionUserId)) {
    return (
      <GuardScreen
        statusText={
          isPending ? "Checking your session…" : guardMessage
        }
      />
    );
  }

  if (!sessionUserId) {
    return <GuardScreen statusText="Redirecting to sign in…" />;
  }

  if (guardError) {
    return (
      <GuardScreen
        statusText=""
        error={guardError}
        onRetry={() => setReloadKey((key) => key + 1)}
      />
    );
  }

  if (profileRole !== "admin") {
    return <GuardScreen statusText="Redirecting to your dashboard…" />;
  }

  return (
    <div className="min-h-dvh bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[60] focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:outline-none"
      >
        Skip to content
      </a>

      {/* Fixed sidebar on desktop (≥1024px) */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <SidebarContent
          pathname={pathname}
          displayName={displayName}
          email={email}
          initials={initials}
          signingOut={signingOut}
          onSignOut={handleSignOut}
        />
      </aside>

      {/* Mobile top bar (<1024px) */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-sm sm:px-6 lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-expanded={drawerOpen}
            aria-controls="admin-sidebar"
            aria-label="Open admin navigation"
            className="grid size-10 shrink-0 place-items-center rounded-lg text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Menu aria-hidden className="size-5" />
          </button>
          <Link
            href="/admin"
            className="flex min-w-0 items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <TrainFront aria-hidden className="size-4" />
            </span>
            <span className="truncate font-heading text-lg leading-none tracking-tight text-foreground">
              Railway Express
            </span>
            <span className="hidden rounded-full bg-secondary px-2 py-0.5 text-[0.7rem] font-semibold text-secondary-foreground sm:inline">
              Admin
            </span>
          </Link>
        </div>
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold tracking-wide text-primary-foreground"
        >
          {initials}
        </span>
      </header>

      {/* Mobile drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            aria-hidden
            className="absolute inset-0 bg-pine/50"
            onClick={() => setDrawerOpen(false)}
          />
          <div
            id="admin-sidebar"
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation"
            className="absolute inset-y-0 left-0 flex w-[min(19rem,calc(100vw-3rem))] flex-col border-r border-sidebar-border bg-sidebar shadow-2xl"
          >
            <button
              ref={closeDrawerRef}
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close admin navigation"
              className="absolute top-3.5 right-3 z-10 grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <X aria-hidden className="size-4.5" />
            </button>
            <SidebarContent
              pathname={pathname}
              displayName={displayName}
              email={email}
              initials={initials}
              signingOut={signingOut}
              onSignOut={handleSignOut}
              onNavigate={() => setDrawerOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <main
          id="main-content"
          className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-9"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
