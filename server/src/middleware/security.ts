import type { RequestHandler } from "express";
import { AppError } from "../lib/errors.ts";

/**
 * JSON routes reject form/multipart bodies with the documented
 * 415 UNSUPPORTED_MEDIA_TYPE instead of silently seeing an empty body.
 * Security headers are applied with helmet in app.ts.
 */
export const requireJsonBody: RequestHandler = (req, _res, next) => {
  if (!req.is("application/json")) {
    next(
      new AppError(
        "UNSUPPORTED_MEDIA_TYPE",
        "Content-Type must be application/json.",
      ),
    );
    return;
  }
  next();
};
