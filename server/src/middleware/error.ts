import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, isDuplicateKeyError } from "../lib/errors.ts";
import { logger } from "../lib/logger.ts";

interface BodyParserError {
  type?: string;
  status?: number;
  statusCode?: number;
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(
    new AppError(
      "NOT_FOUND",
      `No route matches ${req.method} ${req.path}.`,
    ),
  );
};

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const requestId = req.requestId ?? res.locals.requestId ?? "";

  if (error instanceof AppError) {
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
        requestId,
        retryable: error.retryable,
      },
    });
    return;
  }

  // Body parser failures from express.json().
  const parserError = error as BodyParserError;
  if (parserError?.type === "entity.too.large") {
    res.status(413).json({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body exceeds the 1 MB limit.",
        details: [],
        requestId,
        retryable: false,
      },
    });
    return;
  }

  if (
    parserError?.type === "entity.parse.failed" ||
    (error instanceof SyntaxError && parserError?.status === 400)
  ) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request body is not valid JSON.",
        details: [],
        requestId,
        retryable: false,
      },
    });
    return;
  }

  if (isDuplicateKeyError(error)) {
    res.status(409).json({
      error: {
        code: "CONFLICT",
        message: "The resource conflicts with an existing record.",
        details: [],
        requestId,
        retryable: false,
      },
    });
    return;
  }

  logger.error("Unhandled request error", {
    requestId,
    method: req.method,
    path: req.path,
    error: error instanceof Error ? error.message : String(error),
  });

  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
      details: [],
      requestId,
      retryable: true,
    },
  });
};
