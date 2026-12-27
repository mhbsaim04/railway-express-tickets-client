import { z } from "zod";

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
export const MAX_PAGE = 10000;

/**
 * Query-string integer parser: only plain base-10 digits are accepted and
 * bounds are enforced. Empty values are treated as missing (documented API
 * string convention), falling back to the default.
 */
export function intQuery(options: {
  min: number;
  max: number;
  defaultValue: number;
}) {
  return z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value.trim() === "") {
        return options.defaultValue;
      }
      const trimmed = value.trim();
      if (!/^\d+$/.test(trimmed)) {
        ctx.addIssue({
          code: "custom",
          message: `Must be an integer between ${options.min} and ${options.max}.`,
        });
        return z.NEVER;
      }
      const parsed = Number(trimmed);
      if (
        !Number.isSafeInteger(parsed) ||
        parsed < options.min ||
        parsed > options.max
      ) {
        ctx.addIssue({
          code: "custom",
          message: `Must be an integer between ${options.min} and ${options.max}.`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

/**
 * Query-string boolean parser: only literal `true` / `false` are accepted.
 * When no default is given, an omitted/empty value yields `undefined`.
 */
export function boolQuery(defaultValue?: boolean) {
  return z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value.trim() === "") {
        return defaultValue;
      }
      const trimmed = value.trim();
      if (trimmed === "true") return true;
      if (trimmed === "false") return false;
      ctx.addIssue({
        code: "custom",
        message: 'Must be "true" or "false".',
      });
      return z.NEVER;
    });
}

/** Free-text search param: trimmed, 1–max chars; empty is treated as absent. */
export function searchQuery(max = 60) {
  return z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) return undefined;
      const trimmed = value.trim();
      if (trimmed === "") return undefined;
      if (trimmed.length > max) {
        ctx.addIssue({
          code: "custom",
          message: `Must be at most ${max} characters.`,
        });
        return z.NEVER;
      }
      return trimmed;
    });
}

export const pageQuery = intQuery({
  min: 1,
  max: MAX_PAGE,
  defaultValue: DEFAULT_PAGE,
});

export const limitQuery = intQuery({
  min: 1,
  max: MAX_LIMIT,
  defaultValue: DEFAULT_LIMIT,
});

export const adminListQuerySchema = z
  .object({
    q: searchQuery(60),
    active: boolQuery(undefined),
    page: pageQuery,
    limit: limitQuery,
  })
  .strict();

export type AdminListQuery = z.infer<typeof adminListQuerySchema>;

export interface ParsedPagination {
  page: number;
  limit: number;
  skip: number;
}

export function toPagination(page: number, limit: number): ParsedPagination {
  return { page, limit, skip: (page - 1) * limit };
}

/** Escapes user input before building a case-insensitive substring regex. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
