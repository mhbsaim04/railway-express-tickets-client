import { Router } from "express";
import trainController from "./train.controller.ts";     

export const trainsRouter = Router();

trainsRouter.get('/', trainController.getAllTrains);