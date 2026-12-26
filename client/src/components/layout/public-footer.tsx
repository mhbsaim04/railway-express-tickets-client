import Link from "next/link";
import { TrainFront } from "lucide-react";

const EXPLORE_LINKS = [
  { label: "Home", href: "/" },
  { label: "Train Routes", href: "/search" },
  { label: "My Bookings", href: "/bookings" },
] as const;

const SUPPORT_LINKS = [
  { label: "Help", href: "/help" },
  { label: "Terms & conditions", href: "/terms" },
] as const;

const linkClassName =
  "inline-flex rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export function PublicFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <Link
              href="/"
              aria-label="Railway Express Tickets — home"
              className="inline-flex items-center gap-3 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                <TrainFront aria-hidden className="size-5" />
              </span>
              <span className="leading-tight">
                <span className="block font-heading text-lg font-normal tracking-tight text-foreground">
                  Railway Express
                </span>
                <span className="block text-xs text-muted-foreground">
                  Ticket booking
                </span>
              </span>
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Search intercity trains, hold your seats, and pay securely to
              receive your e-ticket. Schedules and seat inventory are
              simulated, and payments run in the SSLCommerz sandbox.
            </p>
          </div>

          <nav aria-label="Explore">
            <h2 className="text-sm font-semibold text-foreground">Explore</h2>
            <ul className="mt-4 flex flex-col gap-2.5">
              {EXPLORE_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={linkClassName}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Support">
            <h2 className="text-sm font-semibold text-foreground">Support</h2>
            <ul className="mt-4 flex flex-col gap-2.5">
              {SUPPORT_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={linkClassName}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-border pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} Railway Express Tickets. All rights reserved.</p>
          <p>Sandbox payments only — no real money moves.</p>
        </div>
      </div>
    </footer>
  );
}
