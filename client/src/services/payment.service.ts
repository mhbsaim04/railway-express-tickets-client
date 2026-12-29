import { apiRequest } from "@/services/api-client";
import type {
  CheckoutSession,
  PaymentStatusView,
  ReconcileResult,
} from "@/types/payment";

/**
 * Creates an SSLCommerz Hosted Checkout session for a held booking. Only
 * `{ bookingId }` is sent — amount, currency, PNR, and tran_id are always
 * derived server-side from the booking. The returned `gatewayUrl` is the
 * only URL the browser may navigate to; it is never constructed client-side.
 */
export async function createCheckout(
  bookingId: string,
  idempotencyKey: string,
): Promise<{ checkout: CheckoutSession; replay: boolean }> {
  const result = await apiRequest<CheckoutSession>("/payments/checkout", {
    method: "POST",
    body: { bookingId },
    headers: { "Idempotency-Key": idempotencyKey },
  });
  return { checkout: result.data, replay: result.meta.idempotentReplay === true };
}

export async function getPaymentStatus(
  paymentId: string,
  signal?: AbortSignal,
): Promise<PaymentStatusView> {
  const result = await apiRequest<PaymentStatusView>(
    `/payments/${encodeURIComponent(paymentId)}/status`,
    { signal },
  );
  return result.data;
}

/** Asks the server to query the gateway and finalize if payment landed. */
export async function reconcilePayment(bookingId: string): Promise<ReconcileResult> {
  const result = await apiRequest<ReconcileResult>(
    `/bookings/${encodeURIComponent(bookingId)}/reconcile-payment`,
    { method: "POST", body: {} },
  );
  return result.data;
}
