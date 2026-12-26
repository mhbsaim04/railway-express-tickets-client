const AUTH_PATHS = ["/login", "/register"];

/**
 * Accepts only same-origin relative paths as a post-auth destination.
 * Rejects absolute URLs, protocol-relative URLs, backslashes, and auth pages
 * (which would bounce the user back into the form).
 */
export function getSafeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";

  const value = raw.trim();
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return "/";
  }

  try {
    const url = new URL(value, "http://railway.local");
    if (url.origin !== "http://railway.local") return "/";
    if (
      AUTH_PATHS.some(
        (path) => url.pathname === path || url.pathname.startsWith(`${path}/`),
      )
    ) {
      return "/";
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}
