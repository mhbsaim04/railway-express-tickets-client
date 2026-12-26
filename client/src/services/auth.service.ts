import { authClient } from "@/lib/auth-client";

export interface AuthServiceError {
  code: string;
  message: string;
  /** HTTP status, or 0 when the request never reached the server. */
  status: number;
}

export type AuthServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AuthServiceError };

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
}

export interface SignInInput {
  email: string;
  password: string;
}

function toServiceError(error: {
  code?: string;
  message?: string;
  status?: number;
}): AuthServiceError {
  return {
    code: error.code ?? "UNKNOWN_ERROR",
    message: error.message ?? "Authentication request failed.",
    status: typeof error.status === "number" ? error.status : 0,
  };
}

function networkError(): AuthServiceError {
  return {
    code: "NETWORK_ERROR",
    message: "Could not reach the server.",
    status: 0,
  };
}

/**
 * Creates a passenger account and starts a session.
 * Only name, email, and password are sent: role is server-owned and must never
 * be part of the sign-up payload.
 */
export async function signUpWithEmail(
  input: SignUpInput,
): Promise<AuthServiceResult<{ userId: string | null }>> {
  try {
    const { data, error } = await authClient.signUp.email({
      name: input.name,
      email: input.email,
      password: input.password,
    });

    if (error) {
      return { ok: false, error: toServiceError(error) };
    }

    return { ok: true, data: { userId: data?.user?.id ?? null } };
  } catch {
    return { ok: false, error: networkError() };
  }
}

export async function signInWithEmail(
  input: SignInInput,
): Promise<AuthServiceResult<{ userId: string | null }>> {
  try {
    const { data, error } = await authClient.signIn.email({
      email: input.email,
      password: input.password,
      rememberMe: true,
    });

    if (error) {
      return { ok: false, error: toServiceError(error) };
    }

    return { ok: true, data: { userId: data?.user?.id ?? null } };
  } catch {
    return { ok: false, error: networkError() };
  }
}

export async function signOutCurrentUser(): Promise<AuthServiceResult<null>> {
  try {
    const { error } = await authClient.signOut();
    if (error) {
      return { ok: false, error: toServiceError(error) };
    }
    return { ok: true, data: null };
  } catch {
    return { ok: false, error: networkError() };
  }
}

/**
 * Mints the short-lived API JWT. Callers keep it in memory only; it is never
 * written to localStorage or placed in a URL.
 */
export async function getAccessToken(): Promise<string | null> {
  try {
    const { data, error } = await authClient.token();
    if (error || !data?.token) return null;
    return data.token;
  } catch {
    return null;
  }
}

/** Reactive session state for client components (reads the session cookie). */
export function useAuthSession() {
  return authClient.useSession();
}
