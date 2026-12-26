import { Router } from "express";
import { trainsRouter } from "../features/trains/trains.route.ts";
import { availabilityRouter } from "../features/availability/availability.route.ts";

const router = Router()
router.use('/trains', trainsRouter);
router.use('/availability', availabilityRouter)

export default router;