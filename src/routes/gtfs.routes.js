import { Router } from 'express';
import { getDepartures } from '../services/gtfs.service.js';

const router = Router();

router.get('/departures', (req, res) => {
  res.json(getDepartures(req.query.date || undefined));
});

export default router;
