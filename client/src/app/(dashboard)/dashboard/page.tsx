import type { Metadata } from "next";

import { PassengerDashboard } from "@/features/dashboard/passenger-dashboard";

export const metadata: Metadata = {
  title: "Dashboard",
  description:
    "Your upcoming journeys, e-tickets, and passenger account details.",
};

export default function DashboardPage() {
  return <PassengerDashboard />;
}
