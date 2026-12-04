import type { ApiErrorBody, ApiErrorDetail, ApiMeta } from "@/types/api";

const API_BASE_PATH = "/api/v1";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: ApiErrorDetail[];
  readonly requestId: string;
  readonly retryable: boolean;

  constructor(status: number, body: Partial<ApiErrorBody>) {
    super(body.error?.message ?? `Request failed with status ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.code = body.error?.code ?? "INTERNAL_ERROR";
    this.details = body.error?.details ?? [];
    this.requestId = body.error?.requestId ?? "";
    this.retryable = body.error?.retryable ?? false;
  }
}

export interface ApiResult<T> {
  data: T;
  meta: ApiMeta;
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  token?: string | null;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResult<T>> {
  const { body, token, headers, ...init } = options;

  const response = await fetch(`${API_BASE_PATH}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "X-Request-Id": crypto.randomUUID(),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (response.status === 204) {
    return {
      data: undefined as T,
      meta: { requestId: response.headers.get("x-request-id") ?? "" },
    };
  }

  const payload = (await response.json()) as ApiResult<T> | ApiErrorBody;

  if (!response.ok) {
    throw new ApiError(response.status, payload as ApiErrorBody);
  }

  return payload as ApiResult<T>;
}
