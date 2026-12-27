import type { Metadata } from "next";

import { AdminSchedulesPage } from "@/features/admin/schedules-page";

export const metadata: Metadata = {
  title: "Schedules",
};

export default function AdminSchedulesRoute() {
  return <AdminSchedulesPage />;
}
