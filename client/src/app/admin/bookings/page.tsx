import type { Metadata } from "next";

import { AdminBookingsPage } from "@/features/admin/bookings-page";

export const metadata: Metadata = {
  title: "Bookings",
};

export default function AdminBookingsRoute() {
  return <AdminBookingsPage />;
}
