import type { Metadata } from "next";

import { JourneyDetail } from "@/features/search/journey-detail";

export const metadata: Metadata = {
  title: "Journey details",
};

export default async function JourneyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ scheduleId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { scheduleId } = await params;
  const query = await searchParams;
  const get = (key: string): string => {
    const value = query[key];
    return typeof value === "string" ? value : "";
  };

  return (
    <JourneyDetail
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
