"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/services/api-client";
import { useAuthSession } from "@/services/auth.service";
import { createBooking } from "@/services/booking.service";
import { getSchedule, getScheduleSeats } from "@/services/schedule.service";
import { SEAT_CLASS_LABELS } from "@/types/catalog";
import type { Gender, IdType, PassengerInput } from "@/types/booking";
import type {
  ScheduleDetail,
  ScheduleSeats,
} from "@/types/schedule";
import { cn } from "@/lib/utils";
import {
  formatDuration,
  formatFare,
  formatServiceDate,
  formatTimeDhaka,
  subtractDecimalKm,
} from "@/features/search/format";

export interface CheckoutSearch {
  scheduleId: string;
  seats: string;
  fromIdx: string;
  toIdx: string;
  origin: string;
  destination: string;
  date: string;
}

interface PassengerFormState {
  name: string;
  age: string;
  gender: Gender | "";
  idType: IdType | "";
  idNumber: string;
}

interface FieldErrorMap {
  [key: string]: string | undefined;
}

const ID_NUMBER_PATTERN = /^[A-Za-z0-9]{4,30}$/;
const PHONE_PATTERN = /^\+?[0-9]{10,15}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emptyPassenger(): PassengerFormState {
  return { name: "", age: "", gender: "", idType: "", idNumber: "" };
}

function addOffsetMinutes(iso: string, offsetMin: number): string {
  return new Date(new Date(iso).getTime() + offsetMin * 60_000).toISOString();
}

export function CheckoutForm({ search }: { search: CheckoutSearch }) {
  const router = useRouter();
  const { data: session, isPending: sessionPending } = useAuthSession();
  const signedInUser = session?.user ?? null;

  const seatIds = useMemo(
    () =>
      [...new Set(search.seats.split(",").map((id) => id.trim()).filter(Boolean))].slice(0, 6),
    [search.seats],
  );
  const fromIdx = Number(search.fromIdx);
  const toIdx = Number(search.toIdx);
  const segmentValid =
    Number.isInteger(fromIdx) &&
    Number.isInteger(toIdx) &&
    fromIdx >= 0 &&
    toIdx > fromIdx;

  const [detail, setDetail] = useState<ScheduleDetail | null>(null);
  const [seatsData, setSeatsData] = useState<ScheduleSeats | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [passengers, setPassengers] = useState<PassengerFormState[]>([]);
  const [contact, setContact] = useState({ name: "", email: "", phone: "" });
  const [coupon, setCoupon] = useState("");
  const [couponError, setCouponError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [seatConflicts, setSeatConflicts] = useState<Set<number>>(new Set());
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // One key per checkout mount; reused across retries of this submission so
  // a double click or a network retry can never create a second hold.
  const idempotencyKeyRef = useRef<string>("");
  if (!idempotencyKeyRef.current) {
    idempotencyKeyRef.current =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `checkout-${Date.now().toString(36)}`;
  }

  useEffect(() => {
    if (!segmentValid || seatIds.length === 0 || !search.scheduleId) return;
    const controller = new AbortController();
    setLoadError(null);
    Promise.all([
      getSchedule(search.scheduleId, controller.signal),
      getScheduleSeats(search.scheduleId, { fromIdx, toIdx }, controller.signal),
    ])
      .then(([detailResult, seatsResult]) => {
        if (controller.signal.aborted) return;
        setDetail(detailResult);
        setSeatsData(seatsResult);
        setPassengers((current) =>
          seatIds.map((_, index) => current[index] ?? emptyPassenger()),
        );
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(
          error instanceof ApiError
            ? error.message
            : "Could not load this journey. Please try again.",
        );
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.scheduleId, fromIdx, toIdx, seatIds.length, reloadKey]);

  const seatInfoById = useMemo(() => {
    const map = new Map<
      string,
      {
        coachCode: string;
        seatNumber: string;
        class: ScheduleSeats["coaches"][number]["class"];
        fare: string;
        status: string;
      }
    >();
    for (const coach of seatsData?.coaches ?? []) {
      for (const seat of coach.seats) {
        map.set(seat.id, {
          coachCode: coach.code,
          seatNumber: seat.number,
          class: coach.class,
          fare: seat.fare,
          status: seat.status,
        });
      }
    }
    return map;
  }, [seatsData]);

  const unavailableAtLoad = seatIds.filter((id) => {
    const info = seatInfoById.get(id);
    return info !== undefined && info.status !== "available";
  });

  const selectedClass = useMemo(() => {
    for (const id of seatIds) {
      const info = seatInfoById.get(id);
      if (info) return info.class;
    }
    return undefined;
  }, [seatIds, seatInfoById]);

  const farePerSeat = selectedClass && detail ? detail.fareByClass[selectedClass] : undefined;
  const segment = useMemo(() => {
    if (!detail) return null;
    const fromStop = detail.route.stops[fromIdx];
    const toStop = detail.route.stops[toIdx];
    if (!fromStop || !toStop) return null;
    return {
      fromStop,
      toStop,
      departureTime: addOffsetMinutes(detail.departureTime, fromStop.departureOffsetMin),
      arrivalTime: addOffsetMinutes(detail.departureTime, toStop.arrivalOffsetMin),
      durationMin: toStop.arrivalOffsetMin - fromStop.departureOffsetMin,
      distanceKm: subtractDecimalKm(toStop.distanceKm, fromStop.distanceKm),
    };
  }, [detail, fromIdx, toIdx]);

  function updatePassenger(index: number, patch: Partial<PassengerFormState>) {
    setPassengers((current) =>
      current.map((passenger, i) => (i === index ? { ...passenger, ...patch } : passenger)),
    );
    setFieldErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[`passengers.${index}.${key}`];
      return next;
    });
    setSeatConflicts((current) => {
      if (!current.has(index)) return current;
      const next = new Set(current);
      next.delete(index);
      return next;
    });
  }

  function validate(): PassengerInput[] | null {
    const errors: FieldErrorMap = {};
    const inputs: PassengerInput[] = [];

    passengers.forEach((passenger, index) => {
      const name = passenger.name.trim();
      if (name.length < 1 || name.length > 120) {
        errors[`passengers.${index}.name`] = "Enter the passenger's full name.";
      }
      const age = Number(passenger.age);
      if (!Number.isInteger(age) || age < 0 || age > 120) {
        errors[`passengers.${index}.age`] = "Enter an age between 0 and 120.";
      }
      if (!passenger.gender) {
        errors[`passengers.${index}.gender`] = "Select a gender.";
      }
      if (!passenger.idType) {
        errors[`passengers.${index}.idType`] = "Select an ID type.";
      }
      if (!ID_NUMBER_PATTERN.test(passenger.idNumber.trim())) {
        errors[`passengers.${index}.idNumber`] = "Use 4–30 letters or digits.";
      }
      inputs.push({
        name,
        age,
        gender: (passenger.gender || "other") as Gender,
        idType: (passenger.idType || "nid") as IdType,
        idNumber: passenger.idNumber.trim(),
      });
    });

    if (contact.name.trim().length < 1 || contact.name.trim().length > 120) {
      errors["contact.name"] = "Enter the contact person's name.";
    }
    if (!EMAIL_PATTERN.test(contact.email.trim())) {
      errors["contact.email"] = "Enter a valid email address.";
    }
    if (!PHONE_PATTERN.test(contact.phone.trim())) {
      errors["contact.phone"] = "Use 10–15 digits, optionally starting with +.";
    }

    setCouponError(null);
    if (coupon.trim() && !/^[A-Z0-9-]{1,32}$/.test(coupon.trim())) {
      setCouponError("Coupon codes use 1–32 uppercase letters, digits, or hyphens.");
      errors["couponCode"] = "invalid";
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      const firstKey = Object.keys(errors).find((key) => key !== "couponCode") ?? "couponCode";
      const elementId = firstKey.startsWith("passengers.")
        ? `passenger-${firstKey.split(".")[1]}-${firstKey.split(".")[2]}`
        : firstKey === "couponCode"
          ? "coupon-code"
          : firstKey.replace(".", "-");
      document.getElementById(elementId)?.focus();
      return null;
    }
    return inputs;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setGeneralError(null);

    const passengerInputs = validate();
    if (!passengerInputs) return;

    setSubmitting(true);
    try {
      const outcome = await createBooking(
        {
          scheduleId: search.scheduleId,
          fromIdx,
          toIdx,
          seats: seatIds,
          passengers: passengerInputs,
          contact: {
            name: contact.name.trim(),
            email: contact.email.trim(),
            phone: contact.phone.trim(),
          },
          ...(coupon.trim() ? { couponCode: coupon.trim() } : {}),
        },
        idempotencyKeyRef.current,
      );
      router.push(`/bookings/${outcome.booking.id}`);
    } catch (cause: unknown) {
      if (cause instanceof ApiError) {
        if (cause.code === "SEAT_UNAVAILABLE") {
          const conflicts = new Set<number>();
          const mapped: FieldErrorMap = {};
          for (const detailItem of cause.details) {
            const match = /^seats\.(\d+)$/.exec(detailItem.path ?? "");
            if (match) {
              conflicts.add(Number(match[1]));
              mapped[`passengers.${match[1]}.name`] = detailItem.message;
            }
          }
          setSeatConflicts(conflicts);
          setFieldErrors((current) => ({ ...current, ...mapped }));
          setGeneralError(
            "One of your seats was just taken. The conflicting seats are marked below — pick new seats and try again.",
          );
          return;
        }
        if (cause.code === "COUPON_INVALID") {
          setCouponError(cause.message);
          setGeneralError(null);
          return;
        }
        if (cause.code === "INVALID_PASSENGER") {
          const mapped: FieldErrorMap = {};
          for (const detailItem of cause.details) {
            if (detailItem.path) mapped[detailItem.path] = detailItem.message;
          }
          setFieldErrors((current) => ({ ...current, ...mapped }));
          setGeneralError("Please fix the highlighted passenger details.");
          return;
        }
        if (cause.code === "VALIDATION_ERROR") {
          const mapped: FieldErrorMap = {};
          for (const detailItem of cause.details) {
            if (detailItem.path) mapped[detailItem.path] = detailItem.message;
          }
          if (Object.keys(mapped).length > 0) {
            setFieldErrors((current) => ({ ...current, ...mapped }));
            setGeneralError("Please fix the highlighted fields.");
            return;
          }
        }
        setGeneralError(cause.message || "We couldn't create your booking. Please try again.");
      } else {
        setGeneralError("We couldn't create your booking. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const invalidParams = !segmentValid || seatIds.length === 0 || !search.scheduleId;
  const seatsPageHref = `/trains/${search.scheduleId}/seats?fromIdx=${fromIdx}&toIdx=${toIdx}${
    search.origin ? `&origin=${encodeURIComponent(search.origin)}` : ""
  }${search.destination ? `&destination=${encodeURIComponent(search.destination)}` : ""}${
    search.date ? `&date=${encodeURIComponent(search.date)}` : ""
  }`;
  const signInHref = `/login?next=${encodeURIComponent(
    `/checkout?scheduleId=${search.scheduleId}&seats=${seatIds.join(",")}&fromIdx=${fromIdx}&toIdx=${toIdx}`,
  )}`;

  const inputClass =
    "flex h-11 w-full rounded-lg border border-input bg-card px-3 text-base shadow-[0_1px_0_rgba(18,26,22,0.03)] transition-[border-color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 aria-invalid:border-destructive md:text-sm dark:bg-input/30";

  return (
    <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <Link href={seatsPageHref} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        Back to seat selection
      </Link>

      <header className="mt-5">
        <p className="text-sm font-semibold tracking-wide text-primary uppercase">Checkout</p>
        <h1 className="mt-2 font-heading text-4xl leading-[1.05] tracking-tight text-foreground sm:text-5xl">
          Passenger details
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
          One form per seat. Submitting holds your seats for 10 minutes while you pay —
          the fare is always confirmed by the server.
        </p>
      </header>

      {invalidParams ? (
        <div role="alert" className="mt-6 rounded-3xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
          <h2 className="font-heading text-2xl tracking-tight text-foreground">Missing seat selection</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Choose 1–6 seats for a segment first, then come back to enter passenger details.
          </p>
          <Link href={seatsPageHref} className="mt-5 inline-flex h-10 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
            Choose seats
          </Link>
        </div>
      ) : loadError ? (
        <div role="alert" className="mt-6 rounded-3xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
          <h2 className="font-heading text-2xl tracking-tight text-foreground">Couldn&apos;t load your journey</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{loadError}</p>
          <Button type="button" className="mt-5 h-10 rounded-xl font-semibold" onClick={() => setReloadKey((key) => key + 1)}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-6">
            {!sessionPending && !signedInUser ? (
              <div role="status" className="rounded-2xl border border-signal/40 bg-accent/60 px-4 py-3 text-sm text-foreground">
                <span className="font-semibold">Sign in to hold seats.</span>{" "}
                Booking needs an account so your hold, payment, and e-ticket stay tied to you.{" "}
                <Link href={signInHref} className="font-semibold text-primary underline underline-offset-2">
                  Sign in
                </Link>
              </div>
            ) : null}

            {unavailableAtLoad.length > 0 ? (
              <div role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
                <span className="font-semibold">Some seats changed.</span>{" "}
                {unavailableAtLoad
                  .map((id) => {
                    const info = seatInfoById.get(id);
                    return info ? `${info.coachCode} ${info.seatNumber}` : "a selected seat";
                  })
                  .join(", ")}{" "}
                {unavailableAtLoad.length === 1 ? "is" : "are"} now unavailable — submitting will
                fail for {unavailableAtLoad.length === 1 ? "that seat" : "those seats"}.{" "}
                <Link href={seatsPageHref} className="font-semibold text-primary underline underline-offset-2">
                  Review seats
                </Link>
              </div>
            ) : null}

            {generalError ? (
              <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm font-medium text-foreground">
                {generalError}
              </p>
            ) : null}

            {seatIds.map((seatId, index) => {
              const info = seatInfoById.get(seatId);
              const conflicted = seatConflicts.has(index);
              return (
                <fieldset
                  key={seatId}
                  className={cn(
                    "rounded-3xl border bg-card p-5 shadow-sm sm:p-6",
                    conflicted ? "border-destructive/50" : "border-border",
                  )}
                >
                  <legend className="px-1">
                    <span className="font-heading text-xl tracking-tight text-foreground">
                      Passenger {index + 1}
                    </span>
                    <span className="ml-2 text-sm text-muted-foreground">
                      {info ? `Coach ${info.coachCode} · Seat ${info.seatNumber} · ${SEAT_CLASS_LABELS[info.class]}` : "Selected seat"}
                      {info ? ` · ${formatFare(info.fare)}` : ""}
                    </span>
                    {conflicted ? (
                      <span role="alert" className="ml-2 text-sm font-semibold text-destructive">
                        No longer available
                      </span>
                    ) : null}
                  </legend>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Label htmlFor={`passenger-${index}-name`} className="mb-1.5">Full name</Label>
                      <Input id={`passenger-${index}-name`} value={passengers[index]?.name ?? ""} onChange={(event) => updatePassenger(index, { name: event.target.value })} aria-invalid={fieldErrors[`passengers.${index}.name`] ? true : undefined} aria-describedby={fieldErrors[`passengers.${index}.name`] ? `passengers.${index}.name-error` : undefined} className="h-11" placeholder="As on the ID document" />
                      <FieldError id={`passengers.${index}.name-error`} message={fieldErrors[`passengers.${index}.name`]} />
                    </div>
                    <div>
                      <Label htmlFor={`passenger-${index}-age`} className="mb-1.5">Age</Label>
                      <Input id={`passenger-${index}-age`} type="number" min={0} max={120} inputMode="numeric" value={passengers[index]?.age ?? ""} onChange={(event) => updatePassenger(index, { age: event.target.value })} aria-invalid={fieldErrors[`passengers.${index}.age`] ? true : undefined} aria-describedby={fieldErrors[`passengers.${index}.age`] ? `passengers.${index}.age-error` : undefined} className="h-11" placeholder="34" />
                      <FieldError id={`passengers.${index}.age-error`} message={fieldErrors[`passengers.${index}.age`]} />
                    </div>
                    <div>
                      <Label htmlFor={`passenger-${index}-gender`} className="mb-1.5">Gender</Label>
                      <select id={`passenger-${index}-gender`} value={passengers[index]?.gender ?? ""} onChange={(event) => updatePassenger(index, { gender: event.target.value as Gender | "" })} aria-invalid={fieldErrors[`passengers.${index}.gender`] ? true : undefined} className={inputClass}>
                        <option value="">Select gender</option>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                        <option value="other">Other</option>
                      </select>
                      <FieldError id={`passengers.${index}.gender-error`} message={fieldErrors[`passengers.${index}.gender`]} />
                    </div>
                    <div>
                      <Label htmlFor={`passenger-${index}-idType`} className="mb-1.5">ID type</Label>
                      <select id={`passenger-${index}-idType`} value={passengers[index]?.idType ?? ""} onChange={(event) => updatePassenger(index, { idType: event.target.value as IdType | "" })} aria-invalid={fieldErrors[`passengers.${index}.idType`] ? true : undefined} className={inputClass}>
                        <option value="">Select ID type</option>
                        <option value="nid">National ID (NID)</option>
                        <option value="passport">Passport</option>
                        <option value="birth_registration">Birth registration</option>
                      </select>
                      <FieldError id={`passengers.${index}.idType-error`} message={fieldErrors[`passengers.${index}.idType`]} />
                    </div>
                    <div>
                      <Label htmlFor={`passenger-${index}-idNumber`} className="mb-1.5">ID number</Label>
                      <Input id={`passenger-${index}-idNumber`} value={passengers[index]?.idNumber ?? ""} onChange={(event) => updatePassenger(index, { idNumber: event.target.value })} aria-invalid={fieldErrors[`passengers.${index}.idNumber`] ? true : undefined} aria-describedby={fieldErrors[`passengers.${index}.idNumber`] ? `passengers.${index}.idNumber-error` : undefined} className="h-11" placeholder="1990012345678" autoComplete="off" />
                      <FieldError id={`passengers.${index}.idNumber-error`} message={fieldErrors[`passengers.${index}.idNumber`]} />
                      <p className="mt-1.5 text-xs text-muted-foreground">Never shown in full anywhere — tickets mask it.</p>
                    </div>
                  </div>
                </fieldset>
              );
            })}

            <section aria-label="Contact details" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
              <h2 className="font-heading text-xl tracking-tight text-foreground">Contact for this booking</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Label htmlFor="contact-name" className="mb-1.5">Contact name</Label>
                  <Input id="contact-name" value={contact.name} onChange={(event) => { setContact((c) => ({ ...c, name: event.target.value })); clearField("contact.name"); }} aria-invalid={fieldErrors["contact.name"] ? true : undefined} className="h-11" autoComplete="name" />
                  <FieldError id="contact.name-error" message={fieldErrors["contact.name"]} />
                </div>
                <div>
                  <Label htmlFor="contact-email" className="mb-1.5">Email</Label>
                  <Input id="contact-email" type="email" value={contact.email} onChange={(event) => { setContact((c) => ({ ...c, email: event.target.value })); clearField("contact.email"); }} aria-invalid={fieldErrors["contact.email"] ? true : undefined} className="h-11" autoComplete="email" />
                  <FieldError id="contact.email-error" message={fieldErrors["contact.email"]} />
                </div>
                <div>
                  <Label htmlFor="contact-phone" className="mb-1.5">Phone</Label>
                  <Input id="contact-phone" type="tel" value={contact.phone} onChange={(event) => { setContact((c) => ({ ...c, phone: event.target.value })); clearField("contact.phone"); }} aria-invalid={fieldErrors["contact.phone"] ? true : undefined} className="h-11" autoComplete="tel" placeholder="+8801XXXXXXXXX" />
                  <FieldError id="contact.phone-error" message={fieldErrors["contact.phone"]} />
                </div>
              </div>
            </section>

            <section aria-label="Coupon" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
              <h2 className="font-heading text-xl tracking-tight text-foreground">Coupon code</h2>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <div className="flex-1">
                  <Label htmlFor="coupon-code" className="mb-1.5">Coupon (optional)</Label>
                  <Input id="coupon-code" value={coupon} onChange={(event) => { setCoupon(event.target.value.toUpperCase()); setCouponError(null); }} aria-invalid={couponError ? true : undefined} aria-describedby={couponError ? "coupon-code-error" : undefined} className="h-11 uppercase" placeholder="EID2026" autoComplete="off" />
                  <FieldError id="coupon-code-error" message={couponError ?? undefined} />
                </div>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Codes are validated by the server when you confirm — an unrecognised code
                is rejected without losing your passenger details.
              </p>
            </section>

            <Button
              type="submit"
              disabled={submitting || !signedInUser || sessionPending}
              className="h-12 w-full rounded-xl text-base font-semibold shadow-sm sm:w-auto sm:px-8"
            >
              {submitting ? (
                <>
                  <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground motion-reduce:animate-none" />
                  Holding your seats…
                </>
              ) : (
                <>
                  <Ticket aria-hidden data-icon="inline-start" />
                  Hold seats for 10 minutes
                </>
              )}
            </Button>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck aria-hidden className="size-4 shrink-0" />
              Submitting creates the hold only — payment comes next, and nothing is charged yet.
            </p>
          </form>

          <aside className="space-y-6 lg:sticky lg:top-24" aria-label="Fare summary">
            {detail && segment ? (
              <section className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
                <h2 className="font-heading text-xl tracking-tight text-foreground">Journey</h2>
                <p className="mt-2 text-sm font-semibold text-foreground">
                  {detail.train.number} · {detail.train.name}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                  <CalendarDays aria-hidden className="size-4" />
                  {formatServiceDate(detail.date)}
                </p>
                <dl className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">From</dt>
                    <dd className="font-semibold">{segment.fromStop.station?.code} · {formatTimeDhaka(segment.departureTime)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">To</dt>
                    <dd className="font-semibold">{segment.toStop.station?.code} · {formatTimeDhaka(segment.arrivalTime)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Duration</dt>
                    <dd className="font-semibold">{formatDuration(segment.durationMin)} · {segment.distanceKm} km</dd>
                  </div>
                </dl>
              </section>
            ) : null}

            <section aria-label="Review your booking" className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
              <h2 className="font-heading text-xl tracking-tight text-foreground">Review your booking</h2>
              <ul className="mt-3 space-y-2 text-sm">
                {seatIds.map((seatId, index) => {
                  const info = seatInfoById.get(seatId);
                  const passengerName = passengers[index]?.name.trim();
                  return (
                    <li key={seatId} className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground">
                          {passengerName || `Passenger ${index + 1}`}
                          {passengerName ? (
                            <span className="sr-only"> (entered)</span>
                          ) : (
                            <span className="text-muted-foreground"> — not entered yet</span>
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {info
                            ? `Coach ${info.coachCode} · Seat ${info.seatNumber} · ${SEAT_CLASS_LABELS[info.class]}`
                            : "Selected seat"}
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {info ? formatFare(info.fare) : "—"}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                Check names match the ID documents — they print on the ticket exactly as
                entered. You can still edit the forms on the left.
              </p>
            </section>

            <section className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
              <h2 className="font-heading text-xl tracking-tight text-foreground">Fare summary</h2>
              <dl className="mt-4 space-y-2 text-sm">
                {seatIds.map((seatId, index) => {
                  const info = seatInfoById.get(seatId);
                  return (
                    <div key={seatId} className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">
                        {info ? `${info.coachCode} ${info.seatNumber}` : `Seat ${index + 1}`}
                        {info ? ` · ${SEAT_CLASS_LABELS[info.class]}` : ""}
                      </dt>
                      <dd className="tabular-nums">
                        {info ? formatFare(info.fare) : farePerSeat ? formatFare(farePerSeat) : "—"}
                      </dd>
                    </div>
                  );
                })}
                <div className="flex justify-between border-t border-border pt-2">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="tabular-nums">{farePerSeat ? formatFare(farePerSeat, seatIds.length) : "—"}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Tax</dt>
                  <dd className="tabular-nums">৳0.00</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Discount</dt>
                  <dd className="tabular-nums">−৳0.00</dd>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-base">
                  <dt className="font-semibold">Total</dt>
                  <dd className="font-bold tabular-nums">{farePerSeat ? formatFare(farePerSeat, seatIds.length) : "—"}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                The server recomputes the total from the schedule fares when your hold is
                created; this summary must match its response.
              </p>
            </section>
          </aside>
        </div>
      )}
    </main>
  );

  function clearField(key: string) {
    setFieldErrors((current) => ({ ...current, [key]: undefined }));
  }
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 text-sm text-destructive">
      {message}
    </p>
  );
}
