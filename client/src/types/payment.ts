export interface CheckoutSession {
  paymentId: string;
  bookingId: string;
  pnr: string;
  transactionId: string;
  attemptNumber: number;
  provider: string;
  mode: string;
  status: string;
  amount: string;
  currency: string;
  gatewayUrl: string | null;
  sessionKey: string | null;
  gatewaySessionExpiresAt: string | null;
  holdExpiresAt: string | null;
}

export type PaymentNextAction =
  | "poll"
  | "redirect_to_gateway"
  | "retry_payment"
  | "wait_for_admin"
  | "none";

export interface PaymentStatusView {
  payment: {
    id: string;
    bookingId: string;
    pnr: string;
    transactionId: string;
    attemptNumber: number;
    amount: string;
    currency: string;
    status: string;
    fundsCaptured: boolean;
    refundStatus: string;
    refundedAmount: string;
    ipnState: string;
    failureCode: string | null;
    paidAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  booking: {
    id: string;
    pnr: string;
    status: string;
    paymentStatus: string;
    totalFare: string;
    currency: string;
    holdExpiresAt: string | null;
    confirmedAt: string | null;
    cancelledAt: string | null;
  };
  gateway: {
    mode: string;
    gatewayUrl: string | null;
    gatewaySessionExpiresAt: string | null;
  };
  nextAction: PaymentNextAction;
}

export type ReconcileOutcome =
  | "confirmed"
  | "already_confirmed"
  | "still_pending"
  | "not_found"
  | "failed"
  | "refund_queued";

export interface ReconcileResult {
  bookingId: string;
  bookingStatus: string;
  paymentStatus: string;
  transactionId: string;
  outcome: ReconcileOutcome;
}
