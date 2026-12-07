import { Router } from 'express';
import { getDepartures, getMapData } from '../services/gtfs.service.js';

import {canAssignment} from '../services/assignment-authorization.js';
import { scheduleWithBoats } from '../services/machine-boat-plans.js';

const router = Router();

router.get('/departures', (req, res) => {
  const schedule=getDepartures(req.query.date || undefined);
  res.set('Cache-Control', 'private, no-store').json(canAssignment(req.user.id,'read')?scheduleWithBoats(schedule):schedule);
});

router.get('/map', (req, res) => {
  res.set('Cache-Control', 'private, max-age=3600').json(getMapData(req.query.date || undefined));
});

export default router;
