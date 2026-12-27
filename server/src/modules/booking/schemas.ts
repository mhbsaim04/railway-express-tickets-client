import { z } from "zod";
import {
  decimalStringSchema,
  objectIdStringSchema,
  trimmedString,
} from "../../lib/validation.ts";
import { boolQuery, intQuery, pageQuery } from "../../lib/query.ts";
import { BOOKING_STATUSES, PAYMENT_SUMMARY_STATUSES } from "./types.ts";

/**
 * Structural booking schema. Passenger name/age/idNumber are intentionally
 * loose here: the service maps semantic passenger failures to
 * `422 INVALID_PASSENGER` (api-specification §12.2), while malformed types,
 * unknown keys, and enum violations stay `400 VALIDATION_ERROR`.
 */
export const passengerInputSchema = z
  .object({
    name: z.string(),
    age: z.number(),
    gender: z.enum(["male", "female", "other"]),
    idType: z.enum(["nid", "passport", "birth_registration"]),
    idNumber: z.string(),
  })
  .strict();

export type PassengerInput = z.infer<typeof passengerInputSchema>;

export const createBookingSchema = z
  .object({
    scheduleId: objectIdStringSchema,
    fromIdx: z.number().int().min(0),
    toIdx: z.number().int().min(0),
    seats: z.array(objectIdStringSchema).min(1).max(6),
    passengers: z.array(passengerInputSchema).min(1).max(6),
    contact: z
      .object({
        name: trimmedString(1, 120),
        email: z.email(),
        phone: z
          .string()
          .regex(/^\+?[0-9]{10,15}$/, "Phone must be 10-15 digits, optionally prefixed with +."),
      })
      .strict(),
    couponCode: z.string().optional(),
  })
  .strict()
  .refine(
    (body) => new Set(body.seats).size === body.seats.length,
    { path: ["seats"], message: "Seats must be distinct." },
  )
  .refine((body) => body.passengers.length === body.seats.length, {
    path: ["passengers"],
    message: "Passengers must match the number of seats.",
  });

export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export const cancelBookingSchema = z
  .object({
    reason: trimmedString(3, 500).optional(),
    override: z.boolean().optional(),
    refundAmount: decimalStringSchema.optional(),
  })
  .strict();

export type CancelBookingInput = z.infer<typeof cancelBookingSchema>;

export const listBookingsQuerySchema = z
  .object({
    status: z.enum(BOOKING_STATUSES).optional(),
    paymentStatus: z.enum(PAYMENT_SUMMARY_STATUSES).optional(),
    upcoming: boolQuery(false),
    page: pageQuery,
    limit: intQuery({ min: 1, max: 50, defaultValue: 20 }),
  })
  .strict();

export type ListBookingsQuery = z.infer<typeof listBookingsQuerySchema>;
