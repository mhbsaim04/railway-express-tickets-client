"use client";

import { createAuthClient } from "better-auth/react";
import { jwtClient } from "better-auth/client/plugins";

// Same-origin by design: the browser calls /api/auth/* on the Next.js origin
// and next.config.ts rewrites it to the Express API, keeping the session
// cookie first-party. No baseURL is passed so Better Auth uses
// window.location.origin (works on any local port or preview domain).
export const authClient = createAuthClient({
  plugins: [jwtClient()],
});
