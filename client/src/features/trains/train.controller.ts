import type { Request, Response } from "express"

import trainService from "./trains.service.ts"

const getAllTrains = async(req: Request, res: Response) =>{
    const trains = await trainService.loadAllTrains();
    res.send({data: trains})
}

export default {
    getAllTrains
}