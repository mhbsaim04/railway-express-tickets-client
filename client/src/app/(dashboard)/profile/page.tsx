import type { Metadata } from "next";

import { ProfileView } from "@/features/profile/profile-view";

export const metadata: Metadata = {
  title: "Profile",
  description: "Your passenger account details and server-assigned role.",
};

export default function ProfilePage() {
  return <ProfileView />;
}
