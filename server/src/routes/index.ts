import { Router } from "express";
import adminCatalogRouter from "./admin/catalog.ts";
import adminSchedulesRouter from "./admin/schedules.ts";
import bookingsRouter from "./bookings.ts";
import meRouter from "./me.ts";
import schedulesRouter from "./schedules.ts";
import stationsRouter from "./stations.ts";

const router = Router();

router.use("/me", meRouter);
router.use("/stations", stationsRouter);
router.use("/schedules", schedulesRouter);
router.use("/bookings", bookingsRouter);
// Mounted before the catalog router so /admin/schedules resolves here.
router.use("/admin/schedules", adminSchedulesRouter);
router.use("/admin", adminCatalogRouter);

export default router;
