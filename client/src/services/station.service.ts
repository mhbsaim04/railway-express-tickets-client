import { apiRequest } from "@/services/api-client";
import type { PublicStation } from "@/types/catalog";

/**
 * Active stations for public search. Cached by the browser/Next proxy for a
 * few minutes; the endpoint is public so no Bearer token is minted.
 */
export async function listPublicStations(
  signal?: AbortSignal,
): Promise<PublicStation[]> {
  const result = await apiRequest<PublicStation[]>("/stations?limit=100", {
    auth: false,
    signal,
  });
  return result.data;
}
