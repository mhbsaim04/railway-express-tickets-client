import { env } from "../../../config/env.ts";
import { AppError } from "../../../lib/errors.ts";
import { logger } from "../../../lib/logger.ts";

/**
 * SSLCommerz Hosted Checkout client (sandbox + live). All credentials stay
 * server-side. Base-URL overrides exist for local tests only and are ignored
 * in production.
 */

export type PaymentMode = "sandbox" | "live";

export interface SslcommerzConfig {
  storeId: string;
  storePassword: string;
  isSandbox: boolean;
  mode: PaymentMode;
}

export function getSslcommerzConfig(): SslcommerzConfig {
  if (!env.sslcommerzStoreId || !env.sslcommerzStorePassword) {
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Payment gateway is not configured (SSLCOMMERZ_STORE_ID / SSLCOMMERZ_STORE_PASSWORD are unset).",
    );
  }
  return {
    storeId: env.sslcommerzStoreId,
    storePassword: env.sslcommerzStorePassword,
    isSandbox: env.sslcommerzIsSandbox,
    mode: env.sslcommerzIsSandbox ? "sandbox" : "live",
  };
}

const SANDBOX_HOST = "sandbox.sslcommerz.com";
const LIVE_HOST = "securepay.sslcommerz.com";
const ALLOWED_HOSTS = new Set([SANDBOX_HOST, LIVE_HOST]);

function overrideBaseUrl(kind: "gateway" | "validation"): string | null {
  if (env.isProduction) return null;
  return kind === "gateway"
    ? env.sslcommerzGatewayBaseUrl ?? null
    : env.sslcommerzValidationBaseUrl ?? null;
}

export function gatewayBaseUrl(config: SslcommerzConfig): string {
  return (
    overrideBaseUrl("gateway") ??
    (config.isSandbox ? `https://${SANDBOX_HOST}` : `https://${LIVE_HOST}`)
  );
}

export function validationBaseUrl(config: SslcommerzConfig): string {
  return (
    overrideBaseUrl("validation") ??
    (config.isSandbox ? `https://${SANDBOX_HOST}` : `https://${LIVE_HOST}`)
  );
}

export class GatewayRejectedError extends Error {
  readonly code = "GATEWAY_REJECTED";
  constructor(message: string) {
    super(message);
    this.name = "GatewayRejectedError";
  }
}

export class GatewayUnavailableError extends Error {
  readonly kind: "timeout" | "unavailable";
  constructor(kind: "timeout" | "unavailable", message: string) {
    super(message);
    this.name = "GatewayUnavailableError";
    this.kind = kind;
  }
}

export class ValidationUnavailableError extends Error {
  readonly code = "VALIDATION_UNAVAILABLE";
  constructor(message: string) {
    super(message);
    this.name = "ValidationUnavailableError";
  }
}

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

export interface CreateSessionParams {
  totalAmount: string;
  currency: string;
  transactionId: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
  customer: {
    name: string;
    email: string;
    phone: string;
    address: string;
    city: string;
    postcode: string;
    country: string;
  };
  productName: string;
  itemCount: number;
  valueA: string;
  valueB: string;
}

export interface CreateSessionResult {
  sessionKey: string;
  gatewayUrl: string;
}

export function isAllowedGatewayHost(gatewayUrl: string, config: SslcommerzConfig): boolean {
  try {
    const url = new URL(gatewayUrl);
    if (overrideBaseUrl("gateway")) {
      return url.href.startsWith(overrideBaseUrl("gateway")!);
    }
    return ALLOWED_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export async function createSession(
  params: CreateSessionParams,
): Promise<CreateSessionResult> {
  const config = getSslcommerzConfig();
  const body = new URLSearchParams({
    store_id: config.storeId,
    store_passwd: config.storePassword,
    total_amount: params.totalAmount,
    currency: params.currency,
    tran_id: params.transactionId,
    success_url: params.successUrl,
    fail_url: params.failUrl,
    cancel_url: params.cancelUrl,
    ipn_url: params.ipnUrl,
    cus_name: params.customer.name,
    cus_email: params.customer.email,
    cus_add1: params.customer.address,
    cus_city: params.customer.city,
    cus_postcode: params.customer.postcode,
    cus_country: params.customer.country,
    cus_phone: params.customer.phone,
    ship_name: params.customer.name,
    ship_add1: params.customer.address,
    ship_city: params.customer.city,
    ship_postcode: params.customer.postcode,
    ship_country: params.customer.country,
    product_name: params.productName,
    product_category: "railway_ticket",
    product_profile: "non-physical-goods",
    shipping_method: "NO",
    num_of_item: String(params.itemCount),
    value_a: params.valueA,
    value_b: params.valueB,
  });

  let response: Response;
  try {
    response = await fetchWithTimeout(
      `${gatewayBaseUrl(config)}/gwprocess/v4/api.php`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        redirect: "manual",
      },
      env.sslcommerzTimeoutMs,
    );
  } catch (error) {
    if (isTimeoutError(error)) {
      throw new GatewayUnavailableError(
        "timeout",
        "SSLCommerz session request timed out.",
      );
    }
    logger.warn("SSLCommerz session request failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    throw new GatewayUnavailableError(
      "unavailable",
      "SSLCommerz session request could not be completed.",
    );
  }

  if (!response.ok) {
    throw new GatewayUnavailableError(
      "unavailable",
      `SSLCommerz session endpoint returned ${response.status}.`,
    );
  }

  let payload: any;
  try {
    payload = await response.json();
  } catch {
    throw new GatewayRejectedError("SSLCommerz returned a malformed session response.");
  }

  if (payload?.status !== "SUCCESS") {
    throw new GatewayRejectedError(
      typeof payload?.failedreason === "string"
        ? `SSLCommerz rejected the session: ${payload.failedreason}`
        : "SSLCommerz rejected the session.",
    );
  }
  const gatewayUrl = typeof payload.GatewayPageURL === "string" ? payload.GatewayPageURL : "";
  const sessionKey = typeof payload.sessionkey === "string" ? payload.sessionkey : "";
  if (!gatewayUrl || !sessionKey || !isAllowedGatewayHost(gatewayUrl, config)) {
    throw new GatewayRejectedError(
      "SSLCommerz returned an unusable gateway redirect.",
    );
  }
  return { sessionKey, gatewayUrl };
}

export interface NormalizedValidation {
  apiConnect: string | null;
  status: string | null;
  transactionId: string | null;
  valId: string | null;
  amount: string | null;
  currency: string | null;
  currencyType: string | null;
  bankTranId: string | null;
  cardType: string | null;
  cardIssuer: string | null;
  cardBrand: string | null;
  riskLevel: number | null;
  riskTitle: string | null;
  tranDate: string | null;
}

/** Whitelisted, redacted validation payload safe to persist (DB design §8.1). */
export function redactValidationResponse(
  payload: any,
): Record<string, unknown> {
  const allowed = [
    "status",
    "amount",
    "currency",
    "currency_type",
    "currency_amount",
    "store_amount",
    "bank_tran_id",
    "card_type",
    "card_issuer",
    "card_brand",
    "risk_level",
    "risk_title",
    "tran_date",
    "tran_id",
    "val_id",
    "APIConnect",
  ] as const;
  const result: Record<string, unknown> = {};
  for (const key of allowed) {
    if (payload && typeof payload === "object" && key in payload) {
      result[key] = payload[key];
    }
  }
  return result;
}

function normalizeValidation(payload: any): NormalizedValidation {
  const riskRaw = Number(payload?.risk_level);
  return {
    apiConnect: typeof payload?.APIConnect === "string" ? payload.APIConnect : null,
    status: typeof payload?.status === "string" ? payload.status : null,
    transactionId: typeof payload?.tran_id === "string" ? payload.tran_id : null,
    valId: typeof payload?.val_id === "string" ? payload.val_id : null,
    amount: payload?.amount != null ? String(payload.amount) : null,
    currency: typeof payload?.currency === "string" ? payload.currency : null,
    currencyType: typeof payload?.currency_type === "string" ? payload.currency_type : null,
    bankTranId:
      typeof payload?.bank_tran_id === "string" ? payload.bank_tran_id : null,
    cardType: typeof payload?.card_type === "string" ? payload.card_type : null,
    cardIssuer: typeof payload?.card_issuer === "string" ? payload.card_issuer : null,
    cardBrand: typeof payload?.card_brand === "string" ? payload.card_brand : null,
    riskLevel: Number.isFinite(riskRaw) ? riskRaw : null,
    riskTitle: typeof payload?.risk_title === "string" ? payload.risk_title : null,
    tranDate: typeof payload?.tran_date === "string" ? payload.tran_date : null,
  };
}

export async function validateTransaction(
  valId: string,
): Promise<{ validation: NormalizedValidation; redacted: Record<string, unknown> }> {
  const config = getSslcommerzConfig();
  const params = new URLSearchParams({
    val_id: valId,
    store_id: config.storeId,
    store_passwd: config.storePassword,
    format: "json",
    v: "1",
  });

  let response: Response;
  try {
    response = await fetchWithTimeout(
      `${validationBaseUrl(config)}/validator/api/validationserverAPI.php?${params.toString()}`,
      { method: "GET", redirect: "manual" },
      Math.min(env.sslcommerzTimeoutMs, 5000),
    );
  } catch (error) {
    throw new ValidationUnavailableError(
      isTimeoutError(error)
        ? "Order validation timed out."
        : "Order validation could not be completed.",
    );
  }
  if (!response.ok) {
    throw new ValidationUnavailableError(
      `Order validation endpoint returned ${response.status}.`,
    );
  }
  let payload: any;
  try {
    payload = await response.json();
  } catch {
    throw new ValidationUnavailableError("Order validation returned a malformed response.");
  }
  return { validation: normalizeValidation(payload), redacted: redactValidationResponse(payload) };
}

export interface TransactionQueryResult {
  found: boolean;
  validation: NormalizedValidation | null;
  redacted: Record<string, unknown>;
}

export async function queryTransaction(
  transactionId: string,
): Promise<TransactionQueryResult> {
  const config = getSslcommerzConfig();
  const params = new URLSearchParams({
    tran_id: transactionId,
    store_id: config.storeId,
    store_passwd: config.storePassword,
    v: "1",
    format: "json",
  });

  let response: Response;
  try {
    response = await fetchWithTimeout(
      `${validationBaseUrl(config)}/validator/api/merchantTransIDvalidationAPI.php?${params.toString()}`,
      { method: "GET", redirect: "manual" },
      Math.min(env.sslcommerzTimeoutMs, 5000),
    );
  } catch (error) {
    if (isTimeoutError(error)) {
      throw new GatewayUnavailableError("timeout", "Transaction query timed out.");
    }
    throw new GatewayUnavailableError(
      "unavailable",
      "Transaction query could not be completed.",
    );
  }
  if (!response.ok) {
    throw new GatewayUnavailableError(
      "unavailable",
      `Transaction query endpoint returned ${response.status}.`,
    );
  }
  let payload: any;
  try {
    payload = await response.json();
  } catch {
    throw new GatewayUnavailableError(
      "unavailable",
      "Transaction query returned a malformed response.",
    );
  }

  // Official shape: { APIConnect: "DONE", element: [ {...}, ... ] } with the
  // latest status winning per element; a VALID element is preferred.
  const elements = Array.isArray(payload?.element)
    ? payload.element
    : Array.isArray(payload?.data)
      ? payload.data
      : payload?.data && typeof payload.data === "object"
        ? [payload.data]
        : Array.isArray(payload)
          ? payload
          : payload && typeof payload === "object"
            ? [payload]
            : [];
  const candidate =
    elements.find((el: any) => el?.status === "VALID" || el?.status === "VALIDATED") ??
    elements[elements.length - 1] ??
    null;

  const apiDone = payload?.APIConnect === "DONE" || elements.length > 0;
  const statusValue = typeof candidate?.status === "string" ? candidate.status : null;
  const found =
    apiDone &&
    candidate != null &&
    (candidate.tran_id != null || candidate.val_id != null) &&
    statusValue !== null &&
    statusValue !== "NOT_FOUND";

  return {
    found: Boolean(found),
    validation: found ? normalizeValidation(candidate) : null,
    redacted: redactValidationResponse(candidate ?? payload),
  };
}
