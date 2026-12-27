import type { ApiErrorBody, ApiErrorDetail, ApiMeta } from "@/types/api";
import { clearAccessToken, getAccessToken } from "./token-store";

const API_BASE_PATH = "/api/v1";
const AUTH_PAGES = ["/login", "/register"];
const NETWORK_MESSAGE =
  "Could not reach the server. Check your connection and try again.";

function defaultCodeFor(status: number): string {
  switch (status) {
    case 0:
      return "NETWORK_ERROR";
    case 401:
      return "UNAUTHENTICATED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 429:
      return "RATE_LIMITED";
    default:
      return "INTERNAL_ERROR";
  }
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: ApiErrorDetail[];
  readonly requestId: string;
  readonly retryable: boolean;

  constructor(
    status: number,
    body: Partial<ApiErrorBody> = {},
    fallbackMessage?: string,
  ) {
    super(
      body.error?.message ??
        fallbackMessage ??
        `Request failed with status ${status}`,
    );
    this.name = "ApiError";
    this.status = status;
    this.code = body.error?.code ?? defaultCodeFor(status);
    this.details = body.error?.details ?? [];
    this.requestId = body.error?.requestId ?? "";
    this.retryable =
      body.error?.retryable ?? (status === 0 || status === 429 || status >= 500);
  }
}

export interface ApiResult<T> {
  data: T;
  meta: ApiMeta;
}

export interface ApiRequestOptions
  extends Omit<RequestInit, "body" | "headers"> {
  body?: unknown;
  /**
   * Explicit Bearer token. When omitted, a token is minted from the session
   * cookie and cached in memory (`auth: false` skips that for public routes).
   */
  token?: string | null;
  auth?: boolean;
  /** Sends `If-Match: "<version>"` for optimistic concurrency on PATCH. */
  ifMatch?: number | string | null;
  /** Set false when the caller wants to render the 401 itself. */
  redirectOnUnauthorized?: boolean;
  headers?: HeadersInit;
}

function asErrorBody(payload: unknown): Partial<ApiErrorBody> {
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    (payload as { error?: unknown }).error &&
    typeof (payload as { error?: unknown }).error === "object"
  ) {
    return payload as ApiErrorBody;
  }
  return {};
}

function buildHeaders(
  body: unknown,
  token: string | null,
  ifMatch: number | string | null | undefined,
  headers: HeadersInit | undefined,
): Headers {
  const result = new Headers(headers);
  if (!result.has("Accept")) result.set("Accept", "application/json");
  if (!result.has("X-Request-Id")) {
    result.set(
      "X-Request-Id",
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `req_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
    );
  }
  if (body !== undefined && !result.has("Content-Type")) {
    result.set("Content-Type", "application/json");
  }
  if (token) result.set("Authorization", `Bearer ${token}`);
  if (ifMatch !== undefined && ifMatch !== null && ifMatch !== "") {
    result.set("If-Match", `"${ifMatch}"`);
  }
  return result;
}

async function parseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function redirectToLogin(): void {
  if (typeof window === "undefined") return;
  const pathname = window.location.pathname;
  if (
    AUTH_PAGES.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`),
    )
  ) {
    return;
  }
  const next = encodeURIComponent(`${pathname}${window.location.search}`);
  window.location.assign(`/login?next=${next}`);
}

/**
 * Single entry point for every `/api/v1/*` call. Attaches the in-memory
 * Bearer JWT, clears it and sends the visitor to sign in on 401, and retries
 * once with a fresh token when a freshly promoted admin's older token is
 * rejected by the coarse role gate.
 */
export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResult<T>> {
  const {
    body,
    token,
    auth = true,
    ifMatch,
    redirectOnUnauthorized = true,
    headers,
    ...init
  } = options;

  let usedToken: string | null = null;
  let tokenWasAuto = false;
  if (token !== undefined) {
    usedToken = token;
  } else if (auth) {
    usedToken = await getAccessToken();
    tokenWasAuto = usedToken !== null;
  }

  const url = `${API_BASE_PATH}${path}`;
  const serializedBody = body === undefined ? undefined : JSON.stringify(body);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers: buildHeaders(serializedBody, usedToken, ifMatch, headers),
        body: serializedBody,
      });
    } catch {
      throw new ApiError(0, {
        error: {
          code: "NETWORK_ERROR",
          message: NETWORK_MESSAGE,
          details: [],
          requestId: "",
          retryable: true,
        },
      });
    }

    if (response.status === 204) {
      return {
        data: undefined as T,
        meta: { requestId: response.headers.get("x-request-id") ?? "" },
      };
    }

    const payload = await parseBody(response);

    if (response.ok) {
      if (
        payload &&
        typeof payload === "object" &&
        "data" in payload &&
        "meta" in payload
      ) {
        return payload as ApiResult<T>;
      }
      throw new ApiError(
        response.status,
        {},
        "Unexpected response from the server.",
      );
    }

    const errorBody = asErrorBody(payload);
    const code = errorBody.error?.code;

    if (response.status === 401) {
      if (auth) clearAccessToken();
      if (auth && redirectOnUnauthorized) redirectToLogin();
      throw new ApiError(401, errorBody);
    }

    if (response.status === 403 && code === "ROLE_CHANGED") {
      // The token's role claim no longer matches users.role. Drop it so the
      // next request (or a retry) mints a token with the current claim.
      clearAccessToken();
      throw new ApiError(403, errorBody);
    }

    if (
      response.status === 403 &&
      code === "FORBIDDEN" &&
      tokenWasAuto &&
      attempt === 0
    ) {
      const refreshed = await getAccessToken({ forceRefresh: true });
      if (refreshed) {
        usedToken = refreshed;
        continue;
      }
    }

    throw new ApiError(response.status, errorBody);
  }

  throw new ApiError(0, {
    error: {
      code: "UNKNOWN_ERROR",
      message: "The request could not be completed.",
      details: [],
      requestId: "",
      retryable: true,
    },
  });
}
