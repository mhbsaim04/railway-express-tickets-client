import type { Request, Response } from "express";
import type { ErrorDetail } from "./errors.ts";

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
}

export function getRequestId(res: Response): string {
  const value = res.locals.requestId;
  return typeof value === "string" ? value : "";
}

export function sendSuccess<T>(
  req: Request,
  res: Response,
  data: T,
  options: {
    status?: number;
    meta?: Record<string, unknown>;
  } = {},
): void {
  res.status(options.status ?? 200).json({
    data,
    meta: {
      requestId: req.requestId,
      ...options.meta,
    },
  });
}

export function sendPaginated<T>(
  req: Request,
  res: Response,
  data: T[],
  pagination: {
    page: number;
    limit: number;
    total: number;
    extraMeta?: Record<string, unknown>;
  },
): void {
  const totalPages = Math.ceil(pagination.total / pagination.limit);
  const meta: PaginationMeta = {
    page: pagination.page,
    limit: pagination.limit,
    total: pagination.total,
    totalPages,
    hasNext: pagination.page * pagination.limit < pagination.total,
  };
  sendSuccess(req, res, data, {
    meta: { ...meta, ...pagination.extraMeta },
  });
}

export function sendNoContent(res: Response): void {
  res.status(204).end();
}

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details: ErrorDetail[];
    requestId: string;
    retryable: boolean;
  };
}
