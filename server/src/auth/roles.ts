export const USER_ROLES = ["passenger", "admin", "operator"] as const;

export type UserRole = (typeof USER_ROLES)[number];

export function isUserRole(value: unknown): value is UserRole {
  return (
    typeof value === "string" &&
    (USER_ROLES as readonly string[]).includes(value)
  );
}

/** Unknown or missing stored roles degrade to the least-privileged role. */
export function normalizeRole(value: unknown): UserRole {
  return isUserRole(value) ? value : "passenger";
}
