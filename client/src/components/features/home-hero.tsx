import Image from "next/image";
import { Clock3, ShieldCheck, Ticket } from "lucide-react";
import { SearchWidget } from "@/features/search/search-widget";

const TRUST_POINTS = [
  { icon: ShieldCheck, label: "Secure checkout" },
  { icon: Clock3, label: "Seats held for 10 minutes" },
  { icon: Ticket, label: "E-ticket with QR code" },
] as const;

export function HomeHero() {
  return (
    <section className="relative isolate overflow-hidden bg-pine text-white">
      <Image
        src="/images/hero%20railway%20train%20bd.webp"
        alt="A Bangladesh Railway train curving along tracks through green fields under a bright blue sky"
        fill
        priority
        sizes="100vw"
        className="object-cover object-center"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-pine/85 via-pine/55 to-pine/10"
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-pine/70 to-transparent"
      />

      <div className="relative mx-auto flex min-h-svh w-full max-w-7xl flex-col justify-center px-4 pt-32 pb-20 sm:px-6 lg:px-8">
        <div className="animate-hero-in max-w-3xl">
          <h1 className="font-heading text-5xl leading-[1.04] tracking-tight text-balance sm:text-6xl lg:text-7xl">
            Book intercity trains without the queue.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-white/85 sm:text-lg">
            Search departures across Bangladesh, hold your seats for ten
            minutes, and pay securely to receive your e-ticket.
          </p>
        </div>

        <div
          id="journey-search"
          className="animate-hero-in-late mt-10 max-w-5xl scroll-mt-28"
        >
          <SearchWidget />
        </div>

        <ul className="animate-hero-in-late mt-7 flex flex-wrap gap-x-7 gap-y-3 text-sm text-white/85">
          {TRUST_POINTS.map((point) => (
            <li key={point.label} className="flex items-center gap-2">
              <point.icon aria-hidden className="size-4 text-signal" />
              {point.label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
