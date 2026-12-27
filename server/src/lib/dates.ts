/**
 * Dhaka (UTC+6, no DST) service-date helpers. `schedules.date` is stored as
 * UTC midnight of the Dhaka service date (YYYY-MM-DDT00:00:00.000Z) and is a
 * grouping key only — never interpreted as an instant.
 */

export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Returns true when `value` is a real calendar date in YYYY-MM-DD form. */
export function isValidDateString(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** The Dhaka calendar date (YYYY-MM-DD) containing the instant `value`. */
export function dhakaDateString(value: Date): string {
  return new Date(value.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Today's date in Dhaka time, as YYYY-MM-DD. */
export function todayDhaka(now: Date = new Date()): string {
  return dhakaDateString(now);
}

/** Stored `schedules.date` value for a service date string. */
export function serviceDateToStoredDate(dateString: string): Date {
  return new Date(`${dateString}T00:00:00.000Z`);
}

/** Service date string (YYYY-MM-DD) from a stored `schedules.date` value. */
export function storedDateToServiceDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 10);
}

/** Adds `minutes` to an instant (route offset arithmetic). */
export function addMinutes(value: Date, minutes: number): Date {
  return new Date(value.getTime() + minutes * 60_000);
}
