import type { UserRole } from "../auth/roles.ts";

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      auth?: {
        userId: string;
        email: string;
        name: string | null;
        /** Coarse role from the JWT claim or the fallback session. */
        role: UserRole;
        /** How the caller authenticated. Mutations require "jwt". */
        via: "jwt" | "session";
      };
    }
  }
}

export {};
