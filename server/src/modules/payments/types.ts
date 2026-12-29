import { Decimal128, ObjectId } from "mongodb";
import { db } from "../../config/db.ts";
import { moneyString, toIsoString } from "../booking/types.ts";

export const PAYMENT_STATUSES = [
  "initiating",
  "initiated",
  "success",
  "failed",
  "cancelled",
  "expired",
  "amount_mismatch",
  "duplicate_success",
  "paid_after_expiry",
  "review",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type IpnState = "none" | "received" | "validating" | "validated" | "rejected" | "error";
export type RefundStatus = "none" | "pending" | "processing" | "refunded" | "failed";
export type PaymentMode = "sandbox" | "live";

export const REFUND_REASONS = [
  "customer_cancel",
  "duplicate_payment",
  "paid_after_expiry",
  "schedule_cancelled",
  "admin_override",
  "amount_mismatch",
] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

export interface PaymentDoc {
  _id: ObjectId;
  bookingId: ObjectId;
  pnr: string;
  userId: ObjectId;
  provider: string;
  mode: PaymentMode;
  storeId: string;
  transactionId: string;
  attemptNumber: number;
  idempotencyKey: string;
  idempotencyPayloadHash: string;
  amount: Decimal128;
  currency: string;
  status: PaymentStatus;
  fundsCaptured: boolean;
  active: boolean;
  leaseUntil: Date | null;
  sessionKey: string | null;
  gatewayUrl: string | null;
  gatewaySessionExpiresAt: Date | null;
  valId: string | null;
  bankTranId: string | null;
  cardType: string | null;
  cardIssuer: string | null;
  cardBrand: string | null;
  cardMasked: string | null;
  riskLevel: number | null;
  riskTitle: string | null;
  gatewayResponse: Record<string, unknown> | null;
  validationResponse: Record<string, unknown> | null;
  ipnPayloadHash: string | null;
  ipnState: IpnState;
  ipnAttempts: number;
  ipnReceivedAt: Date | null;
  ipnProcessedAt: Date | null;
  ipnLastStatus: string | null;
  ipnLastError: string | null;
  failureCode: string | null;
  refundStatus: RefundStatus;
  refundedAmount: Decimal128;
  paidAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface RefundDoc {
  _id: ObjectId;
  paymentId: ObjectId;
  bookingId: ObjectId;
  amount: Decimal128;
  currency: string;
  refundTranId: string;
  reason: RefundReason;
  status: "pending" | "processing" | "succeeded" | "failed" | "abandoned";
  bankTranId: string | null;
  gatewayRef: string | null;
  attempts: number;
  nextAttemptAt: Date;
  lastError: string | null;
  requestedBy: { type: "system" | "admin" | "user"; userId?: ObjectId };
  createdAt: Date;
  updatedAt: Date;
  processedAt: Date | null;
}

export type PaymentEventType =
  | "ipn_received"
  | "validated"
  | "confirmed"
  | "rejected"
  | "duplicate_success"
  | "refund_queued"
  | "refunded";

export interface PaymentEventDoc {
  _id: ObjectId;
  transactionId: string;
  paymentId: ObjectId | null;
  type: PaymentEventType;
  valId: string | null;
  dedupeKey: string;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

export type OutboxType = "ticket_email" | "refund" | "admin_alert" | "booking_email";

export interface OutboxDoc {
  _id: ObjectId;
  type: OutboxType;
  dedupeKey: string;
  payload: Record<string, unknown>;
  status: "pending" | "processing" | "done" | "dead";
  attempts: number;
  nextAttemptAt: Date;
  lockedUntil: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const paymentsCollection = db.collection<PaymentDoc>("payments");
export const refundsCollection = db.collection<RefundDoc>("refunds");
export const paymentEventsCollection = db.collection<PaymentEventDoc>("payment_events");
export const outboxCollection = db.collection<OutboxDoc>("outbox");

export interface PaymentDto {
  id: string;
  bookingId: string;
  pnr: string;
  transactionId: string;
  attemptNumber: number;
  provider: string;
  mode: string;
  amount: string;
  currency: string;
  status: PaymentStatus;
  active: boolean;
  fundsCaptured: boolean;
  sessionKey: string | null;
  gatewayUrl: string | null;
  gatewaySessionExpiresAt: string | null;
  valId: string | null;
  bankTranId: string | null;
  cardType: string | null;
  cardIssuer: string | null;
  cardBrand: string | null;
  riskLevel: number | null;
  ipnState: IpnState;
  ipnAttempts: number;
  ipnReceivedAt: string | null;
  ipnProcessedAt: string | null;
  failureCode: string | null;
  refundStatus: RefundStatus;
  refundedAmount: string;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Public payment projection — never includes store credentials or raw payloads. */
export function serializePayment(doc: PaymentDoc): PaymentDto {
  return {
    id: doc._id.toString(),
    bookingId: doc.bookingId.toString(),
    pnr: doc.pnr,
    transactionId: doc.transactionId,
    attemptNumber: doc.attemptNumber,
    provider: doc.provider,
    mode: doc.mode,
    amount: moneyString(doc.amount),
    currency: doc.currency,
    status: doc.status,
    active: doc.active,
    fundsCaptured: doc.fundsCaptured,
    sessionKey: doc.sessionKey,
    gatewayUrl: doc.gatewayUrl,
    gatewaySessionExpiresAt: doc.gatewaySessionExpiresAt
      ? toIsoString(doc.gatewaySessionExpiresAt)
      : null,
    valId: doc.valId,
    bankTranId: doc.bankTranId,
    cardType: doc.cardType,
    cardIssuer: doc.cardIssuer,
    cardBrand: doc.cardBrand,
    riskLevel: doc.riskLevel,
    ipnState: doc.ipnState,
    ipnAttempts: doc.ipnAttempts,
    ipnReceivedAt: doc.ipnReceivedAt ? toIsoString(doc.ipnReceivedAt) : null,
    ipnProcessedAt: doc.ipnProcessedAt ? toIsoString(doc.ipnProcessedAt) : null,
    failureCode: doc.failureCode,
    refundStatus: doc.refundStatus,
    refundedAmount: moneyString(doc.refundedAmount),
    paidAt: doc.paidAt ? toIsoString(doc.paidAt) : null,
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}
