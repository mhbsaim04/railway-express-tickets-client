import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Reads the optional client X-Request-Id (when it is a safe correlation id)
 * or generates one, exposes it as req.requestId, and echoes it on every
 * response including errors.
 */
export const requestIdMiddleware: RequestHandler = (req, res, next) => {
  const incoming = req.get("x-request-id")?.trim();
  const requestId =
    incoming && REQUEST_ID_PATTERN.test(incoming)
      ? incoming
      : `req_${randomUUID().replace(/-/g, "")}`;

  req.requestId = requestId;
  res.locals.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  next();
};
