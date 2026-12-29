export interface ApiMeta {
  requestId: string;
  idempotentReplay?: boolean;
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  hasNext?: boolean;
}

export interface ApiErrorDetail {
  path?: string;
  code: string;
  message: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details: ApiErrorDetail[];
    requestId: string;
    retryable: boolean;
  };
}

export interface ApiSuccess<T> {
  data: T;
  meta: ApiMeta;
}

export type ApiEnvelope<T> = ApiSuccess<T> | ApiErrorBody;
