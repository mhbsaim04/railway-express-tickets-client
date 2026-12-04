// Server-side environment used by Next.js itself (rewrites, server components).
// Do not expose secrets through NEXT_PUBLIC_* variables.
const DEFAULT_API_ORIGIN = "http://localhost:4000";

export const env = {
  apiOrigin: process.env.API_ORIGIN?.trim() || DEFAULT_API_ORIGIN,
} as const;
