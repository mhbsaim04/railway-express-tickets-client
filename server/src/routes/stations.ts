import { Router } from "express";
import { sendSuccess } from "../lib/http.ts";
import { parseQuery } from "../lib/validation.ts";
import { publicStationsQuerySchema } from "../modules/catalog/schemas.ts";
import { listPublicStations } from "../modules/catalog/stations.service.ts";

const router = Router();

/** GET /api/v1/stations — public, active stations only by default. */
router.get("/", async (req, res) => {
  const query = parseQuery(publicStationsQuerySchema, req.query);
  const { items, total } = await listPublicStations(query);
  res.setHeader("Cache-Control", "public, max-age=300");
  sendSuccess(req, res, items, { meta: { total } });
});

export default router;
