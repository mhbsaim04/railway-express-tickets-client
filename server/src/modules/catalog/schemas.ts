import { z } from "zod";
import {
  decimalStringSchema,
  objectIdStringSchema,
  trimmedString,
} from "../../lib/validation.ts";
import {
  boolQuery,
  limitQuery,
  pageQuery,
  searchQuery,
} from "../../lib/query.ts";
import { SEAT_CLASSES } from "./types.ts";

const nonEmptyUpdate = (value: Record<string, unknown>) =>
  Object.keys(value).length > 0;

const NON_EMPTY_UPDATE_MESSAGE = "Provide at least one field to update.";

// ---------------------------------------------------------------------------
// Stations
// ---------------------------------------------------------------------------

export const stationCodeSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .regex(/^[A-Z]{3,5}$/, "Code must be 3–5 uppercase letters A–Z."),
  );

export const createStationSchema = z
  .object({
    code: stationCodeSchema,
    name: trimmedString(1, 120),
    city: trimmedString(1, 120),
    active: z.boolean().optional(),
  })
  .strict();

export const updateStationSchema = z
  .object({
    name: trimmedString(1, 120).optional(),
    city: trimmedString(1, 120).optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine(nonEmptyUpdate, { message: NON_EMPTY_UPDATE_MESSAGE });

export type CreateStationInput = z.infer<typeof createStationSchema>;
export type UpdateStationInput = z.infer<typeof updateStationSchema>;

export const publicStationsQuerySchema = z
  .object({
    q: searchQuery(60),
    active: boolQuery(undefined),
    limit: limitQuery,
  })
  .strict();

export type PublicStationsQuery = z.infer<typeof publicStationsQuerySchema>;

// ---------------------------------------------------------------------------
// Trains
// ---------------------------------------------------------------------------

export const createTrainSchema = z
  .object({
    number: trimmedString(1, 20),
    name: trimmedString(1, 120),
    operator: trimmedString(1, 120),
  })
  .strict();

export const updateTrainSchema = z
  .object({
    name: trimmedString(1, 120).optional(),
    operator: trimmedString(1, 120).optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine(nonEmptyUpdate, { message: NON_EMPTY_UPDATE_MESSAGE });

export type CreateTrainInput = z.infer<typeof createTrainSchema>;
export type UpdateTrainInput = z.infer<typeof updateTrainSchema>;

export const coachesListQuerySchema = z
  .object({
    active: boolQuery(undefined),
    page: pageQuery,
    limit: limitQuery,
  })
  .strict();

export type CoachesListQuery = z.infer<typeof coachesListQuerySchema>;

// ---------------------------------------------------------------------------
// Coaches and seats
// ---------------------------------------------------------------------------

export const seatClassSchema = z.enum(SEAT_CLASSES);

export const coachLayoutSchema = z
  .object({
    rows: z.number().int().min(1).max(120),
    columns: z.number().int().min(1).max(12),
    aisleAfter: z.number().int().min(1),
  })
  .strict()
  .refine((layout) => layout.aisleAfter < layout.columns, {
    path: ["aisleAfter"],
    message: "aisleAfter must be smaller than columns.",
  });

export const createCoachSchema = z
  .object({
    code: trimmedString(1, 20),
    class: seatClassSchema,
    seatCount: z.number().int().min(1).max(120),
    layout: coachLayoutSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.layout.rows * value.layout.columns < value.seatCount) {
      ctx.addIssue({
        path: ["seatCount"],
        code: "custom",
        message:
          "seatCount must not exceed layout.rows × layout.columns.",
      });
    }
  });

/**
 * OpenAPI lists `{ active?, layout? }`; optional `class`/`seatCount` are
 * accepted here so the documented immutability rule can return
 * `409 COACH_LAYOUT_LOCKED` once the train has a schedule, while still
 * allowing pre-schedule adjustments.
 */
export const updateCoachSchema = z
  .object({
    active: z.boolean().optional(),
    layout: coachLayoutSchema.optional(),
    class: seatClassSchema.optional(),
    seatCount: z.number().int().min(1).max(120).optional(),
  })
  .strict()
  .refine(nonEmptyUpdate, { message: NON_EMPTY_UPDATE_MESSAGE });

export type CreateCoachInput = z.infer<typeof createCoachSchema>;
export type UpdateCoachInput = z.infer<typeof updateCoachSchema>;

export const seatsListQuerySchema = z
  .object({
    active: boolQuery(undefined),
    page: pageQuery,
    limit: limitQuery,
  })
  .strict();

export type SeatsListQuery = z.infer<typeof seatsListQuerySchema>;

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const routeStopInputSchema = z
  .object({
    stationId: objectIdStringSchema,
    sequence: z.number().int().min(0),
    distanceKm: decimalStringSchema,
    arrivalOffsetMin: z.number().int().min(0),
    departureOffsetMin: z.number().int().min(0),
  })
  .strict();

export type RouteStopInput = z.infer<typeof routeStopInputSchema>;

export const createRouteSchema = z
  .object({
    name: trimmedString(1, 120),
    stops: z
      .array(routeStopInputSchema)
      .min(2, "A route needs at least two stops.")
      .max(200, "A route can have at most 200 stops."),
    active: z.boolean().optional(),
  })
  .strict();

export const updateRouteSchema = z
  .object({
    name: trimmedString(1, 120).optional(),
    active: z.boolean().optional(),
    stops: z
      .array(routeStopInputSchema)
      .min(2, "A route needs at least two stops.")
      .max(200, "A route can have at most 200 stops.")
      .optional(),
  })
  .strict()
  .refine(nonEmptyUpdate, { message: NON_EMPTY_UPDATE_MESSAGE });

export type CreateRouteInput = z.infer<typeof createRouteSchema>;
export type UpdateRouteInput = z.infer<typeof updateRouteSchema>;
