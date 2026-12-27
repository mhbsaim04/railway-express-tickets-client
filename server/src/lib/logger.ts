const REDACTED_PATTERNS =
  /passw|secret|token|authorization|cookie|card|idnumber|store_passwd|verify_sign|^cus_|session/i;

/**
 * Recursively redacts secret-like keys. Used for logs and audit diffs so
 * credentials, tokens, and identity numbers never reach durable logs.
 */
export function redact(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value.map((item) => redact(item, seen));
  }
  if (typeof value !== "object") return value;
  if (seen.has(value)) return "[Circular]";
  seen.add(value);

  const result: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(
    value as Record<string, unknown>,
  )) {
    result[key] = REDACTED_PATTERNS.test(key)
      ? "[REDACTED]"
      : redact(nested, seen);
  }
  return result;
}

function write(
  level: "info" | "warn" | "error",
  message: string,
  fields: Record<string, unknown> = {},
): void {
  const entry = {
    level,
    time: new Date().toISOString(),
    message,
    ...(redact(fields) as Record<string, unknown>),
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (message: string, fields?: Record<string, unknown>) =>
    write("info", message, fields),
  warn: (message: string, fields?: Record<string, unknown>) =>
    write("warn", message, fields),
  error: (message: string, fields?: Record<string, unknown>) =>
    write("error", message, fields),
};
