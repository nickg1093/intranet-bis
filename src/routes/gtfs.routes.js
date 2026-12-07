import { Router } from 'express';
import { getDepartures, getMapData } from '../services/gtfs.service.js';

import { scheduleWithBoats } from '../services/machine-boat-plans.js';

const router = Router();

router.get('/departures', (req, res) => {
  res.set('Cache-Control', 'private, no-store').json(scheduleWithBoats(getDepartures(req.query.date || undefined)));
});

router.get('/map', (req, res) => {
  const data=getMapData(req.query.date||undefined);
  res.set('Cache-Control','private, no-store');
  if(req.query.feedId&&req.query.feedId!==data.feedId||req.query.revision&&req.query.revision!==data.dataRevision)return res.status(409).json({error:'Versione degli orari cambiata: ricarica le corse.'});
  res.json(data);
});

export default router;
