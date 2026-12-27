import { apiRequest } from "@/services/api-client";
import type { MeProfile } from "@/types/catalog";

/**
 * GET /api/v1/me — the caller's profile with the server-owned role read from
 * the database. Never returns a password hash or credential secret.
 */
export async function getCurrentProfile(
  signal?: AbortSignal,
): Promise<MeProfile> {
  const result = await apiRequest<MeProfile>("/me", { signal });
  return result.data;
}
