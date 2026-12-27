import type { Metadata } from "next";

import { AdminCoachesPage } from "@/features/admin/coaches-page";

export const metadata: Metadata = {
  title: "Coaches",
};

export default async function AdminTrainCoachesRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AdminCoachesPage trainId={id} />;
}
