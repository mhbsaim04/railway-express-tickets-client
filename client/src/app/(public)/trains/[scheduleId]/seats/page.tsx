import type { Metadata } from "next";

import { SeatSelection } from "@/features/seats/seat-selection";

export const metadata: Metadata = {
  title: "Choose seats",
};

export default async function SeatSelectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ scheduleId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ scheduleId }, query] = await Promise.all([params, searchParams]);
  const get = (key: string): string => {
    const value = query[key];
    return typeof value === "string" ? value : "";
  };

  return (
    <SeatSelection
      scheduleId={scheduleId}
      search={{
        origin: get("origin"),
        destination: get("destination"),
        date: get("date"),
        class: get("class"),
        passengers: get("passengers"),
        fromIdx: get("fromIdx"),
        toIdx: get("toIdx"),
      }}
    />
  );
}
