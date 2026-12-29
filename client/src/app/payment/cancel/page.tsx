import type { Metadata } from "next";

import { PaymentReturn } from "@/features/payments/payment-return";

export const metadata: Metadata = {
  title: "Payment cancelled",
};

export default async function PaymentCancelPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const bookingId = typeof query.bookingId === "string" ? query.bookingId : "";
  return <PaymentReturn variant="cancel" bookingId={bookingId} />;
}
