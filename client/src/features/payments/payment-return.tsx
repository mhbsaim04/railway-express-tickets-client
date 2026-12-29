"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BadgeCheck,
  CalendarDays,
  CircleAlert,
  LoaderCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api-client";
import { getBooking } from "@/services/booking.service";
import { reconcilePayment } from "@/services/payment.service";
import type { BookingDetail } from "@/types/booking";
import { cn } from "@/lib/utils";
import { formatFare, formatServiceDate, formatTimeDhaka } from "@/features/search/format";

export type PaymentReturnVariant = "success" | "fail" | "cancel";

type ReturnState =
  | { status: "working" }
  | { status: "loaded"; booking: BookingDetail }
  | { status: "error"; message: string; notFound: boolean };

const MAX_POLLS = 15;
const POLL_MS = 2000;

export function PaymentReturn({
  variant,
  bookingId,
}: {
  variant: PaymentReturnVariant;
  bookingId: string;
}) {
  const [state, setState] = useState<ReturnState>({ status: "working" });
  const [reloadKey, setReloadKey] = useState(0);
  const reconcileStarted = useRef(false);

  useEffect(() => {
    if (!bookingId) {
      setState({
        status: "error",
        message: "This return link doesn't carry a booking reference.",
        notFound: true,
      });
      return;
    }

    let cancelled = false;
    let timer: number | undefined;

    async function run() {
      setState({ status: "working" });

      if (variant === "success" && !reconcileStarted.current) {
        reconcileStarted.current = true;
        try {
          await reconcilePayment(bookingId);
        } catch {
          // IPN may still be in flight; polling the booking decides.
        }
      }

      for (let attempt = 0; attempt < MAX_POLLS; attempt += 1) {
        try {
          const booking = await getBooking(bookingId);
          if (cancelled) return;
          const settled =
            booking!.status === "confirmed" ||
            booking!.status === "cancelled" ||
            booking!.status === "expired";
          const shouldKeepPolling =
            variant === "success" && booking!.status === "held";
          setState({ status: "loaded", booking });
          if (settled || !shouldKeepPolling) return;
        } catch (error) {
          if (cancelled) return;
          setState({
            status: "error",
            message:
              error instanceof ApiError
                ? error.message
                : "Could not load your booking.",
            notFound: error instanceof ApiError && error.status === 404,
          });
          return;
        }
        if (cancelled) return;
        await new Promise<void>((resolve) => {
          timer = window.setTimeout(resolve, POLL_MS);
        });
      }
    }

    void run();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [bookingId, variant, reloadKey]);

  const booking = state.status === "loaded" ? state.booking : null;

  if (state.status === "loaded" && booking === null) return null;

  return (
    <main id="main-content" className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
      <Link
        href="/bookings"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
      >
        <ArrowLeft aria-hidden className="size-4" />
        My bookings
      </Link>

      {state.status === "working" ? (
        <div className="mt-8 rounded-3xl border border-border bg-card px-6 py-14 text-center shadow-sm">
          <LoaderCircle
            aria-hidden
            className="mx-auto size-10 animate-spin text-primary motion-reduce:animate-none"
          />
          <h1 className="mt-5 font-heading text-3xl tracking-tight text-foreground">
            Confirming your payment…
          </h1>
          <p role="status" className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            We never trust the redirect address — the server is verifying the payment
            with SSLCommerz and checking your booking. This can take a few seconds.
          </p>
        </div>
      ) : state.status === "error" ? (
        <div role="alert" className="mt-8 rounded-3xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center shadow-sm">
          <CircleAlert aria-hidden className="mx-auto size-10 text-destructive" />
          <h1 className="mt-5 font-heading text-3xl tracking-tight text-foreground">
            {state.notFound ? "Booking not found" : "Couldn't verify your payment"}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            {state.message}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {!state.notFound ? (
              <Button type="button" className="h-10 rounded-xl font-semibold" onClick={() => setReloadKey((key) => key + 1)}>
                Try again
              </Button>
            ) : null}
            <Link href="/bookings" className="inline-flex h-10 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-secondary">
              View my bookings
            </Link>
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "mt-8 rounded-3xl border px-6 py-12 text-center shadow-sm",
            booking!.status === "confirmed"
              ? "border-emerald-600/30 bg-emerald-600/5"
              : "border-border bg-card",
          )}
        >
          <span
            className={cn(
              "mx-auto grid size-14 place-items-center rounded-full",
              booking!.status === "confirmed"
                ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-400"
                : booking!.status === "held"
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {booking!.status === "confirmed" ? (
              <BadgeCheck aria-hidden className="size-7" />
            ) : (
              <CircleAlert aria-hidden className="size-7" />
            )}
          </span>

          <h1 className="mt-5 font-heading text-3xl tracking-tight text-foreground">
            {booking!.status === "confirmed"
              ? "Payment confirmed — you're booked!"
              : booking!.status === "held"
                ? variant === "cancel"
                  ? "Payment cancelled at the gateway"
                  : "Payment didn't complete"
                : booking!.status === "expired"
                  ? "This hold has expired"
                  : "This booking was cancelled"}
          </h1>

          <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">
            {booking!.status === "confirmed"
              ? "SSLCommerz validated the payment and your seats are confirmed. Your e-ticket will be issued from this booking."
              : booking!.status === "held"
                ? variant === "cancel"
                  ? "No charge was taken. Your seats are still held while the countdown on your booking runs — you can pay again from there."
                  : "No charge was taken. Your seats are still held while the countdown on your booking runs — you can try paying again from there."
                : booking!.status === "expired"
                  ? "The 10-minute hold ended before payment was validated, so the seats were released. If money was captured, a refund is queued automatically."
                  : "This booking is cancelled, so no seats are held for it any more."}
          </p>

          <dl className="mx-auto mt-6 grid max-w-md gap-2 rounded-2xl bg-secondary/60 px-5 py-4 text-left text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Booking (PNR)</dt>
              <dd className="font-semibold">{booking!.pnr}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Journey</dt>
              <dd className="text-right font-semibold">
                {booking!.journey.trainNumber} · {booking!.journey.originCode} → {booking!.journey.destinationCode}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Departure</dt>
              <dd className="flex items-center gap-1.5 font-semibold">
                <CalendarDays aria-hidden className="size-4 text-muted-foreground" />
                {formatServiceDate(booking!.journey.date)} · {formatTimeDhaka(booking!.journey.departureTime)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Total</dt>
              <dd className="font-bold tabular-nums">{formatFare(booking!.totalFare)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Status</dt>
              <dd className="font-semibold capitalize">
                {booking!.status} · {booking!.paymentStatus.replaceAll("_", " ")}
              </dd>
            </div>
          </dl>

          <div className="mt-7 flex flex-wrap justify-center gap-2">
            <Link
              href={`/bookings/${booking!.id}`}
              className="inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {booking!.status === "held" ? "View booking & pay" : "View booking"}
            </Link>
            <Link
              href="/bookings"
              className="inline-flex h-11 items-center rounded-xl border border-border bg-card px-5 text-sm font-semibold text-foreground transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              My bookings
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}
