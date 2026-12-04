import { Router } from "express";

import { APP_VERSION } from "../constants/app.js";
import { pingDatabase } from "../db/mongo.js";

const router = Router();

router.get("/health", async (req, res) => {
  const { ok } = await pingDatabase();

  res.status(ok ? 200 : 503).json({
    status: ok ? "ok" : "degraded",
    mongo: ok ? "ok" : "unavailable",
    version: APP_VERSION,
    uptimeSeconds: Math.round(process.uptime()),
  });
});

export default router;
