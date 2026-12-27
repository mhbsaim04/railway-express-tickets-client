import { Decimal128 } from "mongodb";

/**
 * Decimal-string helpers. Values are stored as Decimal128 with two decimals
 * and compared/derived as integer hundredths (BigInt) so no float drift can
 * occur. Used for money (BDT) and route distances (km).
 */

const DECIMAL_PATTERN = /^(0|[1-9]\d*)\.\d{2}$/;

export const DECIMAL_STRING_MESSAGE =
  "Must be a decimal string with exactly two decimals, for example \"105.00\".";

export function isDecimalString(value: unknown): value is string {
  return typeof value === "string" && DECIMAL_PATTERN.test(value);
}

/** Parses a fixed two-decimal string into integer hundredths. */
export function decimalToMinor(value: string): bigint {
  const trimmed = value.trim();
  const match = /^(0|[1-9]\d*)\.(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid decimal string: ${value}`);
  }
  return BigInt(match[1]) * 100n + BigInt(match[2]);
}

/** Formats integer hundredths as a fixed two-decimal string. */
export function minorToDecimal(minor: bigint): string {
  if (minor < 0n) {
    throw new Error("Negative decimal values are not supported.");
  }
  const whole = minor / 100n;
  const fraction = (minor % 100n).toString().padStart(2, "0");
  return `${whole.toString()}.${fraction}`;
}

export function minorToDecimal128(minor: bigint): Decimal128 {
  return Decimal128.fromString(minorToDecimal(minor));
}

function expandExponential(text: string): string {
  const [mantissa, exponentPart] = text.toLowerCase().split("e");
  const exponent = Number(exponentPart);
  const negative = mantissa.startsWith("-");
  const unsigned = negative ? mantissa.slice(1) : mantissa;
  const [whole, fraction = ""] = unsigned.split(".");
  const digits = whole + fraction;
  const pointIndex = whole.length + exponent;
  let expanded: string;
  if (pointIndex <= 0) {
    expanded = `0.${"0".repeat(-pointIndex)}${digits}`;
  } else if (pointIndex >= digits.length) {
    expanded = `${digits}${"0".repeat(pointIndex - digits.length)}`;
  } else {
    expanded = `${digits.slice(0, pointIndex)}.${digits.slice(pointIndex)}`;
  }
  return negative ? `-${expanded}` : expanded;
}

export function decimal128ToMinor(value: Decimal128 | string): bigint {
  let text = typeof value === "string" ? value : value.toString();
  // Decimal128.toString() may use scientific notation for extreme values.
  if (/[eE]/.test(text)) {
    text = expandExponential(text);
  }
  if (text.startsWith("-")) {
    throw new Error("Negative decimal values are not supported.");
  }
  const [whole = "0", fraction = ""] = text.split(".");
  const normalizedFraction = (fraction + "00").slice(0, 2);
  return BigInt(whole || "0") * 100n + BigInt(normalizedFraction);
}

export function decimal128ToString(value: Decimal128 | string): string {
  return typeof value === "string" ? value : value.toString();
}

export function decimal128ToPaisa(value: Decimal128 | string): bigint {
  return decimal128ToMinor(value);
}
