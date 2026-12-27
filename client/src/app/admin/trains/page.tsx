import type { Metadata } from "next";

import { AdminTrainsPage } from "@/features/admin/trains-page";

export const metadata: Metadata = {
  title: "Trains",
};

export default function AdminTrainsRoute() {
  return <AdminTrainsPage />;
}
