import { z } from "zod";
import type { ObjectId } from "mongodb";
import { ObjectId as MongoObjectId } from "mongodb";
import { AppError, type ErrorCode } from "./errors.ts";
import { DECIMAL_STRING_MESSAGE, isDecimalString } from "./money.ts";

export const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/;

export const objectIdStringSchema = z
  .string()
  .regex(OBJECT_ID_PATTERN, "Must be a 24-character lowercase hex id.");

export function parseObjectIdString(value: string): ObjectId {
  return new MongoObjectId(value);
}

/** Converts a URL path id to ObjectId, or returns null when malformed. */
export function tryParseObjectId(value: string): ObjectId | null {
  if (!OBJECT_ID_PATTERN.test(value)) return null;
  return new MongoObjectId(value);
}

/** Trims a string and rejects empty values, matching the API string rules. */
export const trimmedString = (min: number, max: number) =>
  z
    .string()
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .min(min, `Must be at least ${min} character(s).`)
        .max(max, `Must be at most ${max} characters.`),
    );

/**
 * Fixed two-decimal string (money / distance). Rejects JSON numbers with a
 * dedicated message so callers get a useful field error.
 */
export const decimalStringSchema = z.custom<string>(
  (value) => isDecimalString(value),
  { message: DECIMAL_STRING_MESSAGE },
);

export function formatZodIssues(
  issues: readonly z.core.$ZodIssue[],
  source: string,
): Array<{ path: string; code: string; message: string }> {
  return issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    return {
      path: path || source,
      code: issue.code,
      message: issue.message,
    };
  });
}

export function parseInput<T>(
  schema: z.ZodType<T>,
  input: unknown,
  source: "body" | "query" | "params",
): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "The request failed validation.",
      formatZodIssues(result.error.issues, source),
    );
  }
  return result.data;
}

/** Rejects unknown query params and maps issues to 400 VALIDATION_ERROR. */
export function parseQuery<T>(schema: z.ZodType<T>, reqQuery: unknown): T {
  return parseInput(schema, reqQuery ?? {}, "query");
}

const IF_MATCH_PATTERN = /^"?(\d+)"?$/;

/**
 * Parses optional If-Match: "<version>". Returns null when absent.
 * Malformed values are rejected with 400 VALIDATION_ERROR.
 */
export function parseIfMatch(header: string | undefined): number | null {
  if (header === undefined) return null;
  const match = IF_MATCH_PATTERN.exec(header.trim());
  if (!match) {
    throw new AppError("VALIDATION_ERROR", "If-Match must be a version number.", [
      {
        path: "If-Match",
        code: "invalid_format",
        message: 'Use the resource version, for example "3".',
      },
    ]);
  }
  const version = Number(match[1]);
  if (!Number.isSafeInteger(version)) {
    throw new AppError("VALIDATION_ERROR", "If-Match must be a version number.", [
      {
        path: "If-Match",
        code: "invalid_format",
        message: "Version is out of range.",
      },
    ]);
  }
  return version;
}

export function validationError(
  message: string,
  details: Array<{ path: string; message: string; code?: string }>,
  code: ErrorCode = "VALIDATION_ERROR",
): AppError {
  return new AppError(
    code,
    message,
    details.map((detail) => ({
      path: detail.path,
      code: detail.code ?? "invalid_value",
      message: detail.message,
    })),
  );
}

export function notFound(message = "The requested resource was not found."): AppError {
  return new AppError("NOT_FOUND", message);
}
