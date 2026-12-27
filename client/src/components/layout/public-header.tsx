"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, Ticket, TrainFront, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { getInitials, getRoleLabel, getUserRole } from "@/features/auth/roles";
import {
  signOutCurrentUser,
  useAuthSession,
} from "@/services/auth.service";

const NAV_ITEMS = [
  { label: "Home", href: "/" },
  { label: "Train Routes", href: "/search" },
  { label: "My Bookings", href: "/bookings" },
  { label: "Help", href: "/help" },
] as const;

const DASHBOARD_NAV_ITEM = { label: "Dashboard", href: "/dashboard" } as const;
const ADMIN_NAV_ITEM = { label: "Admin", href: "/admin" } as const;
const PROFILE_NAV_ITEM = { label: "Profile", href: "/profile" } as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function PublicHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useAuthSession();
  const user = session?.user ?? null;
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const displayName = user?.name?.trim() || "Passenger";
  const roleLabel = user ? getRoleLabel(user) : null;
  const initials = user ? getInitials(user.name) : null;
  const isAdmin = user ? getUserRole(user) === "admin" : false;
  // "Admin" only appears for the coarse admin role; the API still enforces
  // admin access on every route and re-reads users.role on every mutation.
  const navItems = user
    ? [
        NAV_ITEMS[0],
        DASHBOARD_NAV_ITEM,
        ...(isAdmin ? [ADMIN_NAV_ITEM] : []),
        NAV_ITEMS[1],
        NAV_ITEMS[2],
        PROFILE_NAV_ITEM,
        NAV_ITEMS[3],
      ]
    : NAV_ITEMS;
  // The logo already links home, so the signed-in desktop bar drops Home to
  // keep room for Dashboard/Admin/Profile.
  const desktopNavItems = user
    ? navItems.filter((item) => item.href !== "/")
    : navItems;

  const nextQuery =
    pathname !== "/" && pathname !== "/login" && pathname !== "/register"
      ? `?next=${encodeURIComponent(pathname)}`
      : "";
  const loginHref = `/login${nextQuery}`;
  const registerHref = `/register${nextQuery}`;

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    const result = await signOutCurrentUser();
    setSigningOut(false);
    if (result.ok) {
      setMenuOpen(false);
      router.refresh();
    }
  }

  // The home page hero sits under a transparent bar; every other page
  // (and the home page once scrolled) uses the solid glass bar.
  const overHero = pathname === "/";
  const solid = scrolled || !overHero || menuOpen;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-colors duration-300 motion-reduce:transition-none",
        solid
          ? "border-b border-border/70 bg-background/90 text-foreground shadow-[0_1px_24px_rgba(12,43,30,0.07)] backdrop-blur-xl"
          : "border-b border-transparent bg-transparent text-white",
      )}
    >
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:h-[4.5rem] sm:px-6 lg:px-8">
        <Link
          href="/"
          aria-label="Railway Express Tickets — home"
          className="flex items-center gap-3 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm ring-1 ring-white/25">
            <TrainFront aria-hidden className="size-5" />
          </span>
          <span className="leading-tight">
            <span className="block font-heading text-lg font-normal tracking-tight">
              Railway Express
            </span>
            <span
              className={cn(
                "block text-xs",
                solid ? "text-muted-foreground" : "text-white/75",
              )}
            >
              Ticket booking
            </span>
          </span>
        </Link>

        <nav aria-label="Primary" className="hidden lg:block">
          <ul className="flex items-center gap-0.5">
            {desktopNavItems.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative rounded-full px-3 py-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      solid
                        ? "text-muted-foreground hover:bg-muted hover:text-foreground"
                        : "text-white/85 hover:bg-white/10 hover:text-white",
                      active &&
                        (solid
                          ? "font-semibold text-foreground"
                          : "font-semibold text-white"),
                    )}
                  >
                    {item.label}
                    {active ? (
                      <span
                        aria-hidden
                        className="absolute inset-x-4 bottom-0.5 h-0.5 rounded-full bg-signal"
                      />
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          {user ? (
            <>
              <Link
                href={isAdmin ? "/admin" : "/dashboard"}
                aria-label={`${isAdmin ? "Admin dashboard" : "Your dashboard"} — ${displayName}, ${roleLabel}`}
                className={cn(
                  "inline-flex max-w-48 min-w-0 items-center gap-2.5 rounded-full py-1 pr-4 pl-1.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  solid
                    ? "hover:bg-muted"
                    : "ring-1 ring-white/35 hover:bg-white/10",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold tracking-wide",
                    solid
                      ? "bg-primary text-primary-foreground"
                      : "bg-white/20 text-white ring-1 ring-white/40",
                  )}
                >
                  {initials}
                </span>
                <span className="min-w-0 leading-tight">
                  <span
                    className={cn(
                      "block truncate text-sm font-medium",
                      solid ? "text-foreground" : "text-white",
                    )}
                  >
                    {displayName}
                  </span>
                  <span
                    className={cn(
                      "block truncate text-[0.7rem] font-medium",
                      solid ? "text-muted-foreground" : "text-white/75",
                    )}
                  >
                    {roleLabel}
                  </span>
                </span>
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className={cn(
                  "inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
                  solid
                    ? "text-muted-foreground hover:bg-muted hover:text-foreground"
                    : "text-white/85 ring-1 ring-white/35 hover:bg-white/10 hover:text-white",
                )}
              >
                <LogOut aria-hidden className="size-4" />
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : (
            <>
              <Link
                href={loginHref}
                className={cn(
                  "inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  solid
                    ? "text-foreground hover:bg-muted"
                    : "text-white ring-1 ring-white/40 hover:bg-white/10",
                )}
              >
                Sign In
              </Link>
              <Link
                href={registerHref}
                className={cn(
                  "hidden h-10 items-center justify-center rounded-full px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none xl:inline-flex",
                  solid
                    ? "text-muted-foreground hover:bg-muted hover:text-foreground"
                    : "text-white/85 hover:bg-white/10 hover:text-white",
                )}
              >
                Register
              </Link>
            </>
          )}
          <Link
            href="/#journey-search"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-signal px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-signal/90 focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <Ticket aria-hidden className="size-4" />
            Book Tickets
          </Link>
        </div>

        <div className="flex items-center gap-1.5 lg:hidden">
          {user ? (
            <Link
              href={isAdmin ? "/admin" : "/dashboard"}
              aria-label={`${isAdmin ? "Admin dashboard" : "Your dashboard"} — ${displayName}, ${roleLabel}`}
              className={cn(
                "grid size-10 place-items-center rounded-full text-xs font-semibold tracking-wide transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                solid
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "bg-white/15 text-white ring-1 ring-white/40 hover:bg-white/25",
              )}
            >
              {initials}
            </Link>
          ) : null}
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="public-mobile-nav"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((open) => !open)}
            className={cn(
              "grid size-10 place-items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              solid ? "hover:bg-muted" : "hover:bg-white/15",
            )}
          >
            {menuOpen ? (
              <X aria-hidden className="size-5" />
            ) : (
              <Menu aria-hidden className="size-5" />
            )}
          </button>
        </div>
      </div>

      {menuOpen ? (
        <div
          id="public-mobile-nav"
          className="border-t border-border/70 bg-background text-foreground shadow-xl lg:hidden"
        >
          <nav aria-label="Mobile" className="px-4 pt-3 pb-2 sm:px-6">
            <ul className="flex flex-col">
              {navItems.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex h-12 items-center justify-between rounded-xl px-4 text-[0.95rem] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        active
                          ? "bg-secondary font-semibold text-primary"
                          : "text-foreground hover:bg-muted",
                      )}
                    >
                      {item.label}
                      {active ? (
                        <span
                          aria-hidden
                          className="size-1.5 rounded-full bg-signal"
                        />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="px-4 pt-2 pb-4 sm:px-6">
            {user ? (
              <div className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-secondary/60 px-3 py-2.5">
                <span className="inline-flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden
                    className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold tracking-wide text-primary-foreground"
                  >
                    {initials}
                  </span>
                  <span className="min-w-0 leading-tight">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {displayName}
                    </span>
                    <span className="block truncate text-xs font-medium text-muted-foreground">
                      {roleLabel}
                    </span>
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-sm font-medium text-muted-foreground ring-1 ring-border transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
                >
                  <LogOut aria-hidden className="size-4" />
                  {signingOut ? "Signing out…" : "Sign out"}
                </button>
              </div>
            ) : null}

            <div className="flex gap-2">
              {user ? null : (
                <Link
                  href={loginHref}
                  onClick={() => setMenuOpen(false)}
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-full text-sm font-medium ring-1 ring-border transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  Sign In
                </Link>
              )}
              <Link
                href="/#journey-search"
                onClick={() => setMenuOpen(false)}
                className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-signal px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-signal/90 focus-visible:ring-2 focus-visible:ring-signal focus-visible:outline-none"
              >
                <Ticket aria-hidden className="size-4" />
                Book Tickets
              </Link>
            </div>

            {user ? null : (
              <p className="pt-3 text-center text-sm text-muted-foreground">
                New to Railway Express?{" "}
                <Link
                  href={registerHref}
                  onClick={() => setMenuOpen(false)}
                  className="rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  Create an account
                </Link>
              </p>
            )}
          </div>
        </div>
      ) : null}
    </header>
  );
}
