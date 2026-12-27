import type { Metadata } from "next";

import { AdminRoutesPage } from "@/features/admin/routes-page";

export const metadata: Metadata = {
  title: "Routes",
};

export default function AdminRoutesRoute() {
  return <AdminRoutesPage />;
}
