import { AppError } from "../../lib/errors.ts";
import { decimalToMinor } from "../../lib/money.ts";

/**
 * Cancellation refund policy (BR27–BR31, api-specification §17.6). Pure
 * computation over integer paisa — no payment state is mutated here; the
 * caller records the result and (in the payment stage) queues execution.
 */

export const REFUND_FULL_POLICY = "full_refund";
export const REFUND_WITHIN_24H_POLICY = "within_24h_50_percent";
export const REFUND_NONE_POLICY = "none";
export const REFUND_ADMIN_OVERRIDE_POLICY = "admin_override";

export interface RefundPolicyResult {
  policy: string;
  /** Refund amount in integer paisa. */
  refundPaisa: bigint;
  /** Effective refund percentage (100, 50, 0, or custom for overrides). */
  percent: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Passenger policy for a confirmed booking. Throws after departure. */
export function computePassengerRefund(params: {
  departureTime: Date;
  now: Date;
  totalPaisa: bigint;
}): RefundPolicyResult {
  const { departureTime, now, totalPaisa } = params;
  if (now.getTime() >= departureTime.getTime()) {
    throw new AppError(
      "AFTER_DEPARTURE",
      "This train has already departed, so the booking can no longer be cancelled.",
    );
  }
  if (departureTime.getTime() - now.getTime() > DAY_MS) {
    return { policy: REFUND_FULL_POLICY, refundPaisa: totalPaisa, percent: 100 };
  }
  // 50% with half-up rounding to the nearest paisa.
  const half = (totalPaisa + BigInt(1)) / BigInt(2);
  return { policy: REFUND_WITHIN_24H_POLICY, refundPaisa: half, percent: 50 };
}

/** Parses a decimal-string amount into paisa, capped by the caller. */
export function parseRefundAmountPaisa(value: string): bigint {
  return decimalToMinor(value);
}
