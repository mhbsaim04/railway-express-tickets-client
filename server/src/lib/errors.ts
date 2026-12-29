export interface ErrorDetail {
  path: string;
  code: string;
  message: string;
}

interface CatalogEntry {
  status: number;
  retryable: boolean;
  message: string;
}

/**
 * Stable error catalog from docs/api-specification.md §16.
 * Domain codes map to fixed HTTP statuses and retryability.
 */
export const ERROR_CATALOG = {
  VALIDATION_ERROR: {
    status: 400,
    retryable: false,
    message: "The request failed validation.",
  },
  MONEY_FORMAT: {
    status: 400,
    retryable: false,
    message: "Money must be a decimal string with exactly two decimals.",
  },
  INVALID_ROUTE: {
    status: 400,
    retryable: false,
    message: "Unknown station pair, or origin equals destination.",
  },
  INVALID_DATE: {
    status: 400,
    retryable: false,
    message: "Journey date must be today or later (Dhaka time).",
  },
  INVALID_SEGMENT: {
    status: 400,
    retryable: false,
    message: "The requested segment is outside the route.",
  },
  UNSUPPORTED_MEDIA_TYPE: {
    status: 415,
    retryable: false,
    message: "Content-Type must be application/json.",
  },
  PAYLOAD_TOO_LARGE: {
    status: 413,
    retryable: false,
    message: "Request body exceeds the allowed limit.",
  },
  UNAUTHENTICATED: {
    status: 401,
    retryable: false,
    message: "Authentication is required.",
  },
  FORBIDDEN: {
    status: 403,
    retryable: false,
    message: "You do not have permission to perform this action.",
  },
  ROLE_CHANGED: {
    status: 403,
    retryable: false,
    message: "Your role no longer permits this action. Sign in again.",
  },
  NOT_FOUND: {
    status: 404,
    retryable: false,
    message: "The requested resource was not found.",
  },
  CONFLICT: {
    status: 409,
    retryable: false,
    message: "The resource conflicts with an existing record.",
  },
  VERSION_CONFLICT: {
    status: 409,
    retryable: false,
    message: "The resource was modified by someone else. Reload and try again.",
  },
  STATION_IN_USE: {
    status: 409,
    retryable: false,
    message: "Station is referenced by a route. Retire it instead.",
  },
  TRAIN_IN_USE: {
    status: 409,
    retryable: false,
    message: "Train is referenced by a coach or schedule. Retire it instead.",
  },
  ROUTE_IN_USE: {
    status: 409,
    retryable: false,
    message: "Route is referenced by a schedule and cannot be changed or deleted.",
  },
  COACH_LAYOUT_LOCKED: {
    status: 409,
    retryable: false,
    message: "Coach class and seat count are locked once a schedule is published.",
  },
  SCHEDULE_NOT_BOOKABLE: {
    status: 409,
    retryable: false,
    message: "Schedule is not bookable in its current state.",
  },
  SCHEDULE_ALREADY_CANCELLED: {
    status: 409,
    retryable: false,
    message: "Schedule is already cancelled.",
  },
  SCHEDULE_LOCKED: {
    status: 409,
    retryable: false,
    message: "Schedule has bookings; immutable fields cannot change.",
  },
  SCHEDULE_NOT_SCHEDULED: {
    status: 409,
    retryable: false,
    message: "Schedule is not in the scheduled state.",
  },
  IDEMPOTENCY_KEY_INVALID: {
    status: 400,
    retryable: false,
    message: "A valid Idempotency-Key header is required.",
  },
  SCHEDULE_NOT_FOUND: {
    status: 404,
    retryable: false,
    message: "The requested schedule was not found.",
  },
  BOOKING_NOT_FOUND: {
    status: 404,
    retryable: false,
    message: "The requested booking was not found.",
  },
  SEAT_UNAVAILABLE: {
    status: 409,
    retryable: false,
    message: "A requested seat is unavailable for this segment.",
  },
  ACTIVE_HOLD_EXISTS: {
    status: 409,
    retryable: false,
    message: "You already have an active hold. Release it before booking again.",
  },
  BOOKING_LIMIT_REACHED: {
    status: 409,
    retryable: false,
    message: "Booking limit reached for this schedule.",
  },
  IDEMPOTENCY_KEY_REUSED: {
    status: 409,
    retryable: false,
    message: "This Idempotency-Key was already used with a different payload.",
  },
  BOOKING_NOT_HELD: {
    status: 409,
    retryable: false,
    message: "Booking is not in the held state.",
  },
  BOOKING_EXPIRED: {
    status: 409,
    retryable: false,
    message: "This booking's hold has expired.",
  },
  NOT_CANCELLABLE: {
    status: 409,
    retryable: false,
    message: "This booking cannot be cancelled in its current state.",
  },
  CLASS_MISMATCH: {
    status: 422,
    retryable: false,
    message: "All seats in a booking must be the same class.",
  },
  INVALID_PASSENGER: {
    status: 422,
    retryable: false,
    message: "Passenger details failed validation.",
  },
  COUPON_INVALID: {
    status: 422,
    retryable: false,
    message: "This coupon code is not valid.",
  },
  AFTER_DEPARTURE: {
    status: 422,
    retryable: false,
    message: "The train has already departed.",
  },
  REFUND_EXCEEDS_CAPTURED: {
    status: 422,
    retryable: false,
    message: "Refund amount exceeds the captured amount.",
  },
  INVALID_STORE: {
    status: 400,
    retryable: false,
    message: "The callback does not belong to this store.",
  },
  AMOUNT_TOO_SMALL: {
    status: 422,
    retryable: false,
    message: "Amount is below the gateway minimum (10.00 BDT).",
  },
  AMOUNT_TOO_LARGE: {
    status: 422,
    retryable: false,
    message: "Amount exceeds the gateway maximum (500000.00 BDT).",
  },
  BOOKING_NOT_PAYABLE: {
    status: 409,
    retryable: false,
    message: "This booking cannot be paid in its current state.",
  },
  PAYMENT_INITIATION_IN_PROGRESS: {
    status: 409,
    retryable: true,
    message: "A payment session is already being created for this booking.",
  },
  PAYMENT_ATTEMPTS_EXHAUSTED: {
    status: 409,
    retryable: false,
    message: "Five payment attempts already exist for this booking.",
  },
  PAYMENT_REVIEW_REQUIRED: {
    status: 409,
    retryable: false,
    message: "A captured payment needs admin review before another attempt.",
  },
  GATEWAY_REJECTED: {
    status: 502,
    retryable: false,
    message: "The payment gateway rejected this session.",
  },
  GATEWAY_TIMEOUT: {
    status: 504,
    retryable: true,
    message: "The gateway did not respond in time; query before retrying.",
  },
  GATEWAY_UNAVAILABLE: {
    status: 503,
    retryable: true,
    message: "The payment gateway is unavailable.",
  },
  VALIDATION_UNAVAILABLE: {
    status: 503,
    retryable: true,
    message: "Order validation is temporarily unavailable; retry later.",
  },
  UNKNOWN_TRANSACTION: {
    status: 404,
    retryable: false,
    message: "No payment exists for this transaction.",
  },
  PAYMENT_NOT_FOUND: {
    status: 404,
    retryable: false,
    message: "Payment not found.",
  },
  SCHEDULE_CANCELLED: {
    status: 422,
    retryable: false,
    message: "This schedule is no longer bookable.",
  },
  REASON_REQUIRED: {
    status: 422,
    retryable: false,
    message: "A reason is required for this action.",
  },
  RATE_LIMITED: {
    status: 429,
    retryable: true,
    message: "Too many requests. Try again shortly.",
  },
  INTERNAL_ERROR: {
    status: 500,
    retryable: true,
    message: "An unexpected error occurred.",
  },
  SERVICE_UNAVAILABLE: {
    status: 503,
    retryable: true,
    message: "A required dependency is unavailable.",
  },
  INVENTORY_NOT_SEEDED: {
    status: 503,
    retryable: true,
    message: "Seat inventory is not fully seeded; repair then retry.",
  },
  PNR_GENERATION_FAILED: {
    status: 503,
    retryable: true,
    message: "Could not generate a unique booking reference; please retry.",
  },
} as const satisfies Record<string, CatalogEntry>;

export type ErrorCode = keyof typeof ERROR_CATALOG;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly details: ErrorDetail[];

  constructor(
    code: ErrorCode,
    message?: string,
    details: ErrorDetail[] = [],
    options?: { status?: number; retryable?: boolean },
  ) {
    const entry = ERROR_CATALOG[code];
    super(message ?? entry.message);
    this.name = "AppError";
    this.code = code;
    this.status = options?.status ?? entry.status;
    this.retryable = options?.retryable ?? entry.retryable;
    this.details = details;
  }
}

export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}
