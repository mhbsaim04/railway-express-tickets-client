import { z } from "zod";
import {
  decimalStringSchema,
  objectIdStringSchema,
  trimmedString,
} from "../../lib/validation.ts";
import { intQuery, limitQuery, pageQuery, searchQuery } from "../../lib/query.ts";
import { isValidDateString } from "../../lib/dates.ts";
import { decimalToMinor } from "../../lib/money.ts";
import { SEAT_CLASSES } from "../catalog/types.ts";
import { SCHEDULE_STATUSES } from "./types.ts";

const nonEmptyUpdate = (value: Record<string, unknown>) =>
  Object.keys(value).length > 0;

export const NON_EMPTY_UPDATE_MESSAGE = "Provide at least one field to update.";

export const ISO_DATE_MESSAGE = "Must be a date in YYYY-MM-DD form.";

/** YYYY-MM-DD real calendar date (query/body `date` fields). */
export const dateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, ISO_DATE_MESSAGE)
  .refine(isValidDateString, { message: "Must be a real calendar date." });

/** ISO 8601 datetime; parsed into a Date for storage. */
export const isoDateTimeSchema = z
  .string()
  .refine(
    (value) => value.includes("T") && !Number.isNaN(Date.parse(value)),
    { message: "Must be an ISO 8601 datetime, for example 2026-12-10T06:00:00.000Z." },
  )
  .transform((value) => new Date(value));

export const seatClassParamSchema = z.enum(SEAT_CLASSES);

/** Positive fare (> 0.00) as a decimal string. */
function positiveFare() {
  return decimalStringSchema.refine(
    (value) => decimalToMinor(value) > 0n,
    { message: "Fare must be greater than 0.00." },
  );
}

export const fareByClassSchema = z
  .object({
    general: positiveFare(),
    sleeper: positiveFare(),
    ac: positiveFare(),
    business: positiveFare(),
  })
  .strict();

export type FareByClassInput = z.infer<typeof fareByClassSchema>;

export const createScheduleSchema = z
  .object({
    trainId: objectIdStringSchema,
    routeId: objectIdStringSchema,
    date: dateStringSchema,
    departureTime: isoDateTimeSchema,
    fareByClass: fareByClassSchema,
  })
  .strict();

export type CreateScheduleInput = z.infer<typeof createScheduleSchema>;

export const updateScheduleSchema = z
  .object({
    departureTime: isoDateTimeSchema.optional(),
    arrivalTime: isoDateTimeSchema.optional(),
    fareByClass: fareByClassSchema.optional(),
    status: z.enum(SCHEDULE_STATUSES).optional(),
  })
  .strict()
  .refine(nonEmptyUpdate, { message: NON_EMPTY_UPDATE_MESSAGE });

export type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;

export const cancelScheduleSchema = z
  .object({
    reason: trimmedString(1, 500),
  })
  .strict();

export const adminSchedulesQuerySchema = z
  .object({
    q: searchQuery(60),
    status: z.enum(SCHEDULE_STATUSES).optional(),
    date: dateStringSchema.optional(),
    trainId: objectIdStringSchema.optional(),
    routeId: objectIdStringSchema.optional(),
    page: pageQuery,
    limit: limitQuery,
  })
  .strict();

export type AdminSchedulesQuery = z.infer<typeof adminSchedulesQuerySchema>;

// ---------------------------------------------------------------------------
// Public search / detail queries
// ---------------------------------------------------------------------------

export const stationCodeParamSchema = z
  .string()
  .regex(/^[A-Z]{3,5}$/, "Must be a 3-5 letter uppercase station code.");

/** Optional 1-6 passenger count; omitted means "no passenger filter". */
export const passengersQuery = z
  .string()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value.trim() === "") return undefined;
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      ctx.addIssue({ code: "custom", message: "Must be an integer between 1 and 6." });
      return z.NEVER;
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 6) {
      ctx.addIssue({ code: "custom", message: "Must be an integer between 1 and 6." });
      return z.NEVER;
    }
    return parsed;
  });

export const SCHEDULE_SORTS = [
  "departureAsc",
  "departureDesc",
  "durationAsc",
  "fareAsc",
  "fareDesc",
] as const;
export type ScheduleSort = (typeof SCHEDULE_SORTS)[number];

/** Search `limit` differs from admin lists: default 20, max 50. */
export const scheduleSearchLimitQuery = intQuery({
  min: 1,
  max: 50,
  defaultValue: 20,
});

export const scheduleSearchQuerySchema = z
  .object({
    origin: stationCodeParamSchema,
    destination: stationCodeParamSchema,
    date: dateStringSchema,
    class: seatClassParamSchema.optional(),
    passengers: passengersQuery,
    sort: z.enum(SCHEDULE_SORTS).optional().default("departureAsc"),
    page: pageQuery,
    limit: scheduleSearchLimitQuery,
  })
  .strict();

export type ScheduleSearchQuery = z.infer<typeof scheduleSearchQuerySchema>;

/** Required integer query param (segment indexes). */
function requiredIntQuery(options: { min: number; max: number }) {
  return z
    .string()
    .transform((value, ctx) => {
      const trimmed = value.trim();
      if (!/^\d+$/.test(trimmed)) {
        ctx.addIssue({
          code: "custom",
          message: `Must be an integer between ${options.min} and ${options.max}.`,
        });
        return z.NEVER;
      }
      const parsed = Number(trimmed);
      if (!Number.isSafeInteger(parsed) || parsed < options.min || parsed > options.max) {
        ctx.addIssue({
          code: "custom",
          message: `Must be an integer between ${options.min} and ${options.max}.`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

export const scheduleSeatsQuerySchema = z
  .object({
    fromIdx: requiredIntQuery({ min: 0, max: 10_000 }),
    toIdx: requiredIntQuery({ min: 0, max: 10_000 }),
    class: seatClassParamSchema.optional(),
  })
  .strict();

export type ScheduleSeatsQuery = z.infer<typeof scheduleSeatsQuerySchema>;
