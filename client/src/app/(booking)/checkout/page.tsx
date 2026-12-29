import type { Metadata } from "next";

import { CheckoutForm } from "@/features/bookings/checkout-form";

export const metadata: Metadata = {
  title: "Checkout",
};

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const get = (key: string): string => {
    const value = query[key];
    return typeof value === "string" ? value : "";
  };

  return (
    <CheckoutForm
      search={{
        scheduleId: get("scheduleId"),
        seats: get("seats"),
        fromIdx: get("fromIdx"),
        toIdx: get("toIdx"),
        origin: get("origin"),
        destination: get("destination"),
        date: get("date"),
      }}
    />
  );
}
