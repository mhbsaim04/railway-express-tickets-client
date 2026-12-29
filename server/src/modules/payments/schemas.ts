import { z } from "zod";
import { objectIdStringSchema } from "../../lib/validation.ts";

export const createCheckoutSchema = z
  .object({
    bookingId: objectIdStringSchema,
  })
  .strict();

export type CreateCheckoutInput = z.infer<typeof createCheckoutSchema>;
