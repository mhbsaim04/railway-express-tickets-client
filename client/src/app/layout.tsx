import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Railway Express Tickets",
    template: "%s | Railway Express Tickets",
  },
  description:
    "Search intercity train schedules, reserve seats, and manage your railway tickets.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
