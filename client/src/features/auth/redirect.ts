const AUTH_PATHS = ["/login", "/register"];

/** Where a signed-in user lands when no safe `next` path was requested. */
export const DEFAULT_AUTH_DESTINATION = "/dashboard";

/**
 * Accepts only same-origin relative paths as a post-auth destination.
 * Rejects absolute URLs, protocol-relative URLs, backslashes, and auth pages
 * (which would bounce the user back into the form).
 */
export function getSafeNextPath(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_AUTH_DESTINATION;

  const value = raw.trim();
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return DEFAULT_AUTH_DESTINATION;
  }

  try {
    const url = new URL(value, "http://railway.local");
    if (url.origin !== "http://railway.local") return DEFAULT_AUTH_DESTINATION;
    if (
      AUTH_PATHS.some(
        (path) => url.pathname === path || url.pathname.startsWith(`${path}/`),
      )
    ) {
      return DEFAULT_AUTH_DESTINATION;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_AUTH_DESTINATION;
  }
}
