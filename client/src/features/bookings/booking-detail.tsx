"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarDays,
  Clock3,
  Download,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/services/api-client";
import {
  cancelBooking,
  getBooking,
  releaseHold,
} from "@/services/booking.service";
import { createCheckout } from "@/services/payment.service";
import { getCurrentProfile } from "@/services/profile.service";
import type { MeProfile } from "@/types/catalog";
import { SEAT_CLASS_LABELS } from "@/types/catalog";
import type { BookingDetail as BookingDetailType } from "@/types/booking";
import { cn } from "@/lib/utils";
import {
  decimalToPaisa,
  formatDuration,
  formatFare,
  formatServiceDate,
  formatTimeDhaka,
} from "@/features/search/format";

function formatPaisa(paisa: bigint): string {
  const negative = paisa < BigInt(0);
  const abs = negative ? -paisa : paisa;
  const whole = abs / BigInt(100);
  const fraction = (abs % BigInt(100)).toString().padStart(2, "0");
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}৳${grouped}.${fraction}`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${pad(seconds)}`;
}

const STATUS_STYLES: Record<string, string> = {
  held: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  confirmed: "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  cancelled: "bg-muted text-muted-foreground",
  expired: "bg-destructive/10 text-destructive",
};

type LoadState =
  | { status: "loading" }
  | { status: "ready"; booking: BookingDetailType }
  | { status: "error"; error: ApiError };

export function BookingDetailView({ bookingId }: { bookingId: string }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const expiryRefetchDone = useRef(false);

  const [showReleaseConfirm, setShowReleaseConfirm] = useState(false);
  const [showCancelPanel, setShowCancelPanel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const [payPending, setPayPending] = useState(false);
  const [profile, setProfile] = useState<MeProfile | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getCurrentProfile(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setProfile(result);
      })
      .catch(() => {
        // Non-fatal: ownership actions still work for the booking owner.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    getBooking(bookingId, controller.signal)
      .then((booking) => {
        if (controller.signal.aborted) return;
        setState({ status: "ready", booking });
        setSecondsLeft(booking.holdSecondsRemaining);
        expiryRefetchDone.current = false;
        if (booking.status === "held" && booking.holdSecondsRemaining === 0) {
          expiryRefetchDone.current = true;
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          error:
            error instanceof ApiError
              ? error
              : new ApiError(0, {}, "Could not load this booking."),
        });
      });
    return () => controller.abort();
  }, [bookingId, reloadKey]);

  const booking = state.status === "ready" ? state.booking : null;

  // Countdown is driven by the server-computed holdSecondsRemaining; the
  // client clock only ticks it down. At zero we re-read from the server,
  // which is authoritative about expiry.
  useEffect(() => {
    if (!booking || booking.status !== "held" || secondsLeft === null) return;
    if (secondsLeft <= 0) {
      if (!expiryRefetchDone.current) {
        expiryRefetchDone.current = true;
        setAnnouncement("Your hold has expired. These seats are released.");
        setReloadKey((key) => key + 1);
      }
      return;
    }
    if (secondsLeft === 60) {
      setAnnouncement("One minute left to pay before your hold expires.");
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((value) => (value === null ? null : value - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [booking, secondsLeft]);

  function reload() {
    setReloadKey((key) => key + 1);
  }

  async function handlePay() {
    if (payPending) return;
    setPayPending(true);
    setActionError(null);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `checkout-${Date.now().toString(36)}`;
      const { checkout } = await createCheckout(bookingId, idempotencyKey);
      if (!checkout.gatewayUrl) {
        setActionError("The gateway session could not be created. Please try again.");
        return;
      }
      window.location.assign(checkout.gatewayUrl);
    } catch (cause: unknown) {
      setActionError(
        cause instanceof ApiError
          ? cause.message
          : "We couldn't start payment. Please try again.",
      );
      setPayPending(false);
    }
  }

  async function handleRelease() {
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    try {
      await releaseHold(bookingId);
      setShowReleaseConfirm(false);
      setNotice("Hold released. Your seats are available to other passengers again.");
      reload();
    } catch (cause: unknown) {
      if (cause instanceof ApiError && cause.code === "BOOKING_EXPIRED") {
        setShowReleaseConfirm(false);
        setNotice("This hold had already expired, so the seats were released.");
        reload();
        return;
      }
      setActionError(
        cause instanceof ApiError ? cause.message : "We couldn't release this hold.",
      );
    } finally {
      setActionPending(false);
    }
  }

  const isAdminOverride = Boolean(
    profile && profile.role === "admin" && booking && profile.id !== booking.userId,
  );

  async function handleCancel() {
    if (actionPending) return;
    const reason = cancelReason.trim();
    if (isAdminOverride && reason.length < 3) {
      setActionError("As an admin cancelling another passenger's booking, a reason of at least 3 characters is required.");
      return;
    }
    setActionPending(true);
    setActionError(null);
    try {
      const result = await cancelBooking(
        bookingId,
        isAdminOverride
          ? { reason, override: true }
          : reason
            ? { reason }
            : {},
      );
      setShowCancelPanel(false);
      setCancelReason("");
      setNotice(
        result.refund
          ? `Booking cancelled. A refund of ${formatFare(result.refund.amount)} is pending (${result.refund.policy}).`
          : "Booking cancelled and seats released.",
      );
      reload();
    } catch (cause: unknown) {
      setActionError(
        cause instanceof ApiError ? cause.message : "We couldn't cancel this booking.",
      );
    } finally {
      setActionPending(false);
    }
  }

  if (state.status === "loading") {
    return (
      <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <div className="animate-pulse motion-reduce:animate-none" aria-busy="true">
          <div className="h-4 w-44 rounded bg-muted" />
          <div className="mt-4 h-11 w-96 max-w-full rounded bg-muted" />
          <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="h-80 rounded-3xl border border-border bg-card p-6">
              <div className="h-5 w-52 rounded bg-muted" />
              <div className="mt-6 space-y-3">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="h-9 w-full rounded bg-muted" />
                ))}
              </div>
            </div>
            <div className="h-56 rounded-3xl border border-border bg-card p-6">
              <div className="h-5 w-36 rounded bg-muted" />
              <div className="mt-6 h-10 w-full rounded bg-muted" />
            </div>
          </div>
          <span className="sr-only">Loading booking…</span>
        </div>
      </main>
    );
  }

  if (state.status === "error") {
    const notFound = state.error.status === 404;
    return (
      <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <Link href="/bookings" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
          <ArrowLeft aria-hidden className="size-4" />
          My bookings
        </Link>
        <div role="alert" className="mt-6 rounded-3xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
          <h1 className="font-heading text-3xl tracking-tight text-foreground">
            {notFound ? "Booking not found" : "Couldn't load this booking"}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            {notFound
              ? "This booking doesn't exist or isn't yours."
              : state.error.message || "Check your connection and try again."}
          </p>
          {!notFound ? (
            <Button type="button" className="mt-5 h-10 rounded-xl font-semibold" onClick={reload}>
              Try again
            </Button>
          ) : null}
        </div>
      </main>
    );
  }

  if (!booking) return null;

  const { actions } = booking;
  const isHeld = booking.status === "held";
  const departureMs = new Date(booking.journey.departureTime).getTime();
  const nowMs = Date.now();
  const totalPaisa = decimalToPaisa(booking.totalFare);
  const within24h = departureMs - nowMs <= 24 * 60 * 60 * 1000;
  const afterDeparture = nowMs >= departureMs;
  const previewRefund = afterDeparture
    ? null
    : within24h
      ? (totalPaisa + BigInt(1)) / BigInt(2)
      : totalPaisa;

  return (
    <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <Link href="/bookings" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        My bookings
      </Link>

      <header className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold tracking-wide text-primary uppercase">Booking</p>
          <h1 className="mt-2 font-heading text-4xl leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            {booking.pnr}
          </h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">
              {booking.journey.trainNumber} · {booking.journey.trainName}
            </span>
            <span aria-hidden>·</span>
            <span className="inline-flex items-center gap-1">
              <CalendarDays aria-hidden className="size-4" />
              {formatServiceDate(booking.journey.date)}
            </span>
          </p>
        </div>
        <span className={cn("inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold capitalize", STATUS_STYLES[booking.status])}>
          {booking.status}
        </span>
      </header>

      <p aria-live="polite" className="sr-only">{announcement ?? ""}</p>

      {notice ? (
        <p role="status" className="mt-5 rounded-2xl border border-emerald-600/30 bg-emerald-600/10 px-4 py-3 text-sm font-medium text-foreground">
          {notice}
        </p>
      ) : null}

      {isHeld && secondsLeft !== null ? (
        <section
          aria-label="Hold countdown"
          className={cn(
            "mt-6 flex flex-col gap-2 rounded-2xl border px-5 py-4 sm:flex-row sm:items-center sm:justify-between",
            secondsLeft <= 60
              ? "border-destructive/40 bg-destructive/5"
              : "border-amber-500/40 bg-amber-500/10",
          )}
        >
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Clock3 aria-hidden className="size-5 shrink-0" />
            {secondsLeft > 0
              ? "Your seats are held while you pay. Complete payment before the timer runs out — after expiry the seats are released."
              : "Your hold has expired. The seats have been released."}
          </p>
          <p
            role="timer"
            aria-label={`Hold expires in ${formatCountdown(Math.max(0, secondsLeft))}`}
            className={cn(
              "font-heading text-3xl tracking-tight tabular-nums",
              secondsLeft <= 60 ? "text-destructive" : "text-foreground",
            )}
          >
            {formatCountdown(Math.max(0, secondsLeft))}
          </p>
        </section>
      ) : null}

      {booking.status === "expired" ? (
        <p role="status" className="mt-6 rounded-2xl border border-border bg-secondary/60 px-5 py-4 text-sm text-foreground">
          This hold expired before payment, so the seats were released. Search again to book a new hold.
        </p>
      ) : null}
      {booking.status === "cancelled" ? (
        <p role="status" className="mt-6 rounded-2xl border border-border bg-secondary/60 px-5 py-4 text-sm text-foreground">
          This booking was cancelled
          {booking.cancellation ? <> ({booking.cancellation.reason})</> : null}.
          {booking.cancellation && decimalToPaisa(booking.cancellation.refundAmount) > BigInt(0) ? (
            <> Refund of {formatFare(booking.cancellation.refundAmount)} is {booking.paymentStatus === "refunded" ? "complete" : "pending"} under the {booking.cancellation.refundPolicy.replaceAll("_", " ")} policy.</>
          ) : null}
        </p>
      ) : null}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <section aria-label="Journey" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="font-heading text-xl tracking-tight text-foreground">Journey</h2>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Route</dt>
                <dd className="mt-1 font-semibold text-foreground">{booking.journey.routeName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Class</dt>
                <dd className="mt-1 font-semibold text-foreground">{SEAT_CLASS_LABELS[booking.journey.class]}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Departure</dt>
                <dd className="mt-1 font-semibold text-foreground">
                  {booking.journey.originCode} · {formatTimeDhaka(booking.journey.departureTime)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Arrival</dt>
                <dd className="mt-1 font-semibold text-foreground">
                  {booking.journey.destinationCode} · {formatTimeDhaka(booking.journey.arrivalTime)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Duration</dt>
                <dd className="mt-1 font-semibold text-foreground">
                  {formatDuration((new Date(booking.journey.arrivalTime).getTime() - new Date(booking.journey.departureTime).getTime()) / 60_000)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Booked</dt>
                <dd className="mt-1 font-semibold text-foreground">{formatServiceDate(booking.createdAt.slice(0, 10))}</dd>
              </div>
            </dl>
          </section>

          <section aria-label="Seats and passengers" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="font-heading text-xl tracking-tight text-foreground">Seats &amp; passengers</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs tracking-wide text-muted-foreground uppercase">
                    <th scope="col" className="py-2 pr-4 font-semibold">Seat</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Passenger</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Age</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">ID</th>
                    <th scope="col" className="py-2 text-right font-semibold">Fare</th>
                  </tr>
                </thead>
                <tbody>
                  {booking.passengers.map((passenger) => {
                    const seat = booking.seats.find((candidate) => candidate.seatId === passenger.seatId);
                    return (
                      <tr key={passenger.passengerId} className="border-b border-border/60 last:border-0">
                        <td className="py-3 pr-4 font-semibold whitespace-nowrap">
                          {seat ? `${seat.coachCode} · ${seat.seatNumber}` : "—"}
                        </td>
                        <td className="py-3 pr-4">{passenger.name}</td>
                        <td className="py-3 pr-4 tabular-nums">{passenger.age}</td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          {passenger.idType.toUpperCase()} {passenger.idNumberMasked}
                        </td>
                        <td className="py-3 text-right tabular-nums">{formatFare(passenger.fare)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Contact: {booking.contact.name} · {booking.contact.email} · {booking.contact.phone}
            </p>
          </section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-24">
          <section aria-label="Payment summary" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="font-heading text-xl tracking-tight text-foreground">Payment</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="tabular-nums">{formatFare(booking.fareBreakdown.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Tax</dt>
                <dd className="tabular-nums">{formatFare(booking.fareBreakdown.taxAmount)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Discount</dt>
                <dd className="tabular-nums">−{formatFare(booking.fareBreakdown.discount)}</dd>
              </div>
              <div className="flex justify-between border-t border-border pt-2 text-base">
                <dt className="font-semibold">Total ({booking.currency})</dt>
                <dd className="font-bold tabular-nums">{formatFare(booking.totalFare)}</dd>
              </div>
              <div className="flex justify-between border-t border-border pt-2">
                <dt className="text-muted-foreground">Payment status</dt>
                <dd className="font-semibold capitalize">{booking.paymentStatus.replaceAll("_", " ")}</dd>
              </div>
            </dl>

            {actions.canPay ? (
              <>
                <Button
                  type="button"
                  disabled={payPending}
                  onClick={() => void handlePay()}
                  className="mt-5 h-11 w-full rounded-xl font-semibold"
                >
                  <ShieldCheck aria-hidden data-icon="inline-start" />
                  {payPending ? "Redirecting to SSLCommerz…" : "Pay securely"}
                </Button>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  You will be redirected to SSLCommerz to pay{" "}
                  {formatFare(booking.totalFare)}. The amount always comes from this
                  booking, and your hold stays active until the countdown above ends.
                </p>
              </>
            ) : null}

            {actions.canDownloadTicket ? (
              <Button type="button" variant="outline" disabled className="mt-5 h-11 w-full rounded-xl">
                <Download aria-hidden data-icon="inline-start" />
                Download e-ticket
              </Button>
            ) : null}
          </section>

          {actions.canCancel ? (
            <section aria-label="Booking actions" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
              <h2 className="font-heading text-xl tracking-tight text-foreground">Manage booking</h2>

              {isHeld && !showReleaseConfirm && !showCancelPanel ? (
                <div className="mt-4 space-y-2">
                  <Button type="button" variant="outline" className="h-11 w-full rounded-xl" onClick={() => { setShowReleaseConfirm(true); setActionError(null); }}>
                    Release hold
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Releasing frees your seats immediately. This booking was not paid, so no refund is due.
                  </p>
                </div>
              ) : null}

              {showReleaseConfirm ? (
                <div role="alertdialog" aria-label="Confirm releasing your hold" className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
                  <p className="text-sm font-medium text-foreground">
                    Release these seats? Another passenger will be able to book them right away.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Button type="button" variant="outline" className="h-10 flex-1 rounded-lg" disabled={actionPending} onClick={() => setShowReleaseConfirm(false)}>
                      Keep hold
                    </Button>
                    <Button type="button" className="h-10 flex-1 rounded-lg bg-destructive font-semibold text-white hover:bg-destructive/90" disabled={actionPending} onClick={() => void handleRelease()}>
                      {actionPending ? "Releasing…" : "Yes, release"}
                    </Button>
                  </div>
                </div>
              ) : null}

              {!isHeld && !showCancelPanel ? (
                <div className="mt-4">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full rounded-xl border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => { setShowCancelPanel(true); setActionError(null); }}
                  >
                    Cancel booking
                  </Button>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    {booking.status === "confirmed"
                      ? afterDeparture
                        ? "This train has departed, so it can no longer be cancelled."
                        : within24h
                          ? `Cancelling within 24 hours of departure refunds 50% (${previewRefund !== null ? formatPaisa(previewRefund) : "—"}).`
                          : `Cancelling more than 24 hours before departure refunds the full ${formatFare(booking.totalFare)}.`
                      : ""}
                  </p>
                </div>
              ) : null}

              {showCancelPanel ? (
                <div className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
                  <p className="text-sm font-medium text-foreground">
                    {isHeld
                      ? "Cancel this booking and release your seats?"
                      : afterDeparture
                        ? "This train has departed and can no longer be cancelled."
                        : `Cancel and refund ${previewRefund !== null ? formatPaisa(previewRefund) : "—"} (${within24h ? "50% policy" : "full refund"})?`}
                  </p>
                  <div className="mt-3">
                    <Label htmlFor="cancel-reason" className="mb-1.5">
                      {isAdminOverride ? "Reason (required for admin override)" : "Reason (optional)"}
                    </Label>
                    <Input id="cancel-reason" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="Change of plans" className="h-10" maxLength={500} />
                    {isAdminOverride ? (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Admin override: this cancellation is audit-logged with your account and reason.
                      </p>
                    ) : null}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button type="button" variant="outline" className="h-10 flex-1 rounded-lg" disabled={actionPending} onClick={() => setShowCancelPanel(false)}>
                      Keep booking
                    </Button>
                    <Button
                      type="button"
                      className="h-10 flex-1 rounded-lg bg-destructive font-semibold text-white hover:bg-destructive/90"
                      disabled={actionPending || afterDeparture}
                      onClick={() => void handleCancel()}
                    >
                      {actionPending ? "Cancelling…" : "Confirm cancellation"}
                    </Button>
                  </div>
                </div>
              ) : null}

              {actionError ? (
                <p role="alert" className="mt-3 text-sm font-medium text-destructive">{actionError}</p>
              ) : null}
            </section>
          ) : null}

          <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-muted-foreground">
            <Ticket aria-hidden className="mt-0.5 size-4 shrink-0" />
            Your e-ticket with QR code is issued after payment confirms — never before.
          </p>
        </aside>
      </div>
    </main>
  );
}
