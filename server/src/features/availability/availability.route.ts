import express, {type Request, type Response} from 'express';

export const availabilityRouter = express.Router();

availabilityRouter.get('/', (req: Request, res: Response) => {
  res.send('Server is available and coming through rail!!');
});

availabilityRouter.get('/events', (req, res) =>{
     res.send({message: 'tom tom'})
})

// mount the router on an app
