import { env } from "../config/env.js";
import { AppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: `Route ${req.method} ${req.originalUrl} not found`,
      details: [],
      requestId: req.id,
      retryable: false,
    },
  });
}

export function errorHandler(error, req, res, _next) {
  const isAppError = error instanceof AppError;
  const status = isAppError ? error.status : 500;
  const code = isAppError ? error.code : "INTERNAL_ERROR";
  const message = isAppError ? error.message : "An unexpected error occurred.";

  logger.error("request.failed", {
    requestId: req.id,
    method: req.method,
    path: req.originalUrl,
    status,
    code,
    message: error?.message,
    stack: env.NODE_ENV === "production" ? undefined : error?.stack,
  });

  if (res.headersSent) {
    return;
  }

  res.status(status).json({
    error: {
      code,
      message,
      details: isAppError ? error.details : [],
      requestId: req.id,
      retryable: isAppError ? error.retryable : false,
    },
  });
}
