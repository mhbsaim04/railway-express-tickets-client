import type { Metadata } from "next";
import { Archivo, IBM_Plex_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

// Printed-timetable type roles (docs/design/design-prompts.md Step 1):
// Instrument Serif for display titles, Archivo for UI, IBM Plex Mono for data.
const fontDisplay = Instrument_Serif({
  variable: "--font-display",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

const fontSans = Archivo({
  variable: "--font-sans-app",
  subsets: ["latin"],
  display: "swap",
});

const fontData = IBM_Plex_Mono({
  variable: "--font-data",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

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
    <html
      lang="en"
      className={`${fontDisplay.variable} ${fontSans.variable} ${fontData.variable} motion-safe:scroll-smooth`}
    >
      <body>{children}</body>
    </html>
  );
}
