import type { Metadata } from "next";

import { AdminDashboardPage } from "@/features/admin/dashboard-page";

// `admin/page.tsx` lives in the same segment as `admin/layout.tsx`, so the
// layout's title template does not wrap it. Use an absolute title to match
// the other admin pages.
export const metadata: Metadata = {
  title: { absolute: "Dashboard | Admin | Railway Express Tickets" },
};

export default function AdminPage() {
  return <AdminDashboardPage />;
}
