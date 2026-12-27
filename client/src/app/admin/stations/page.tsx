import type { Metadata } from "next";

import { AdminStationsPage } from "@/features/admin/stations-page";

export const metadata: Metadata = {
  title: "Stations",
};

export default function AdminStationsRoute() {
  return <AdminStationsPage />;
}
