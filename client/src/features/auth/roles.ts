export type UserRole = "passenger" | "admin" | "operator";

export const ROLE_LABELS: Record<UserRole, string> = {
  passenger: "Passenger",
  admin: "Admin",
  operator: "Operator",
};

const KNOWN_ROLES: readonly UserRole[] = ["passenger", "admin", "operator"];

/**
 * Better Auth's client session type does not include the custom `role`
 * additional field, so read it defensively and fall back to the default.
 */
export function getUserRole(user: object | null | undefined): UserRole {
  const raw = (user as { role?: unknown } | null | undefined)?.role;
  if (typeof raw === "string" && (KNOWN_ROLES as readonly string[]).includes(raw)) {
    return raw as UserRole;
  }
  return "passenger";
}

export function getRoleLabel(user: object | null | undefined): string {
  return ROLE_LABELS[getUserRole(user)];
}

export function getFirstName(name: string | null | undefined): string {
  return name?.trim().split(/\s+/)[0] || "Passenger";
}

/** Up to two initials from a display name, e.g. "Rahim Uddin" -> "RU". */
export function getInitials(name: string | null | undefined): string {
  const parts = (name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "P";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return `${first}${last}`.toUpperCase() || "P";
}
