import type { Metadata } from "next";

import { SearchResults } from "@/features/search/search-results";

export const metadata: Metadata = {
  title: "Search trains",
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const get = (key: string): string => {
    const value = params[key];
    return typeof value === "string" ? value : "";
  };

  return (
    <SearchResults
      initial={{
        origin: get("origin"),
        destination: get("destination"),
        date: get("date"),
        class: get("class"),
        passengers: get("passengers"),
        sort: get("sort"),
        page: get("page"),
      }}
    />
  );
}
