/** Shared display helpers for search results and journey details. All times
 * are rendered in Asia/Dhaka; fares stay as decimal strings end to end. */

const TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const DHAKA_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Today's date in Dhaka time as YYYY-MM-DD. */
export function todayDhakaISO(): string {
  return DHAKA_DATE.format(new Date());
}

export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

export function addDaysISO(dateString: string, days: number): string {
  const [y, m, d] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** "2026-12-12" -> "Sat, 12 Dec 2026" (date-only, kept in UTC). */
export function formatServiceDate(dateString: string): string {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return dateString;
  return DATE_FORMAT.format(date);
}

/** ISO instant -> "06:00" in Dhaka time. */
export function formatTimeDhaka(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return TIME_FORMAT.format(date);
}

/** Dhaka calendar date (YYYY-MM-DD) of an ISO instant. */
export function dhakaDateOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return DHAKA_DATE.format(date);
}

/** "+1d" when arrival falls on the next Dhaka calendar day, else "". */
export function dayOffsetLabel(departureIso: string, arrivalIso: string): string {
  const dep = dhakaDateOf(departureIso);
  const arr = dhakaDateOf(arrivalIso);
  if (!dep || !arr || dep === arr) return "";
  const diff = Math.round(
    (Date.parse(`${arr}T00:00:00Z`) - Date.parse(`${dep}T00:00:00Z`)) / 86_400_000,
  );
  return diff > 0 ? `+${diff}d` : "";
}

export function formatDuration(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes < 0) return "—";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} h`;
  return `${hours} h ${pad(minutes)} min`;
}

/** Parses a fixed two-decimal string into integer paisa (hundredths). */
export function decimalToPaisa(value: string): bigint {
  const match = /^(0|[1-9]\d*)\.(\d{2})$/.exec(value.trim());
  if (!match) return BigInt(0);
  return BigInt(match[1]) * BigInt(100) + BigInt(match[2]);
}

/** Formats a decimal-string fare, optionally multiplied by a quantity. */
export function formatFare(value: string, quantity = 1): string {
  const paisa = decimalToPaisa(value) * BigInt(Math.max(1, Math.trunc(quantity)));
  const whole = paisa / BigInt(100);
  const fraction = (paisa % BigInt(100)).toString().padStart(2, "0");
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `৳${grouped}.${fraction}`;
}

/** Difference of two decimal-string distances, as a decimal string. */
export function subtractDecimalKm(to: string, from: string): string {
  const diff = decimalToPaisa(to) - decimalToPaisa(from);
  const negative = diff < BigInt(0);
  const abs = negative ? -diff : diff;
  const whole = abs / BigInt(100);
  const fraction = (abs % BigInt(100)).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

export type AvailabilityTone = "soldout" | "few" | "available";

export function availabilityInfo(
  available: number,
): { label: string; tone: AvailabilityTone } {
  if (available <= 0) return { label: "Sold out", tone: "soldout" };
  if (available <= 5) return { label: `${available} left`, tone: "few" };
  return { label: `${available} available`, tone: "available" };
}
