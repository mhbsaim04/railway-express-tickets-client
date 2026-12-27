import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RequestHandler } from "express";
import { pingMongo } from "../config/db.ts";

function readAppVersion(): string {
  try {
    const serverRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../..",
    );
    const raw = readFileSync(path.join(serverRoot, "package.json"), "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === "string" ? parsed.version : "0.1.0";
  } catch {
    return "0.1.0";
  }
}

const APP_VERSION = readAppVersion();

/**
 * GET /health — not under /api/v1, not wrapped in the success envelope.
 * 200 when the process is up and Mongo answers ping, 503 otherwise.
 */
export const healthHandler: RequestHandler = async (_req, res) => {
  const mongoOk = await pingMongo();
  res.setHeader("Cache-Control", "no-store");
  res.status(mongoOk ? 200 : 503).json({
    status: mongoOk ? "ok" : "degraded",
    mongo: mongoOk ? "ok" : "unavailable",
    version: APP_VERSION,
    uptimeSeconds: Math.floor(process.uptime()),
  });
};
