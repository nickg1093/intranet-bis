import { Router } from 'express';
import {requireCapability} from '../services/authorization-runtime.js';
import { createHash } from 'node:crypto';
import { getMeteoSnapshot } from '../services/meteo-snapshot.service.js';
import { getMeteoHistory } from '../services/meteo-history.service.js';

const router = Router();
router.get('/', requireCapability('weather.read'), async (_req, res) => {
  // Tre fonti indipendenti: un guasto non blocca gli altri sensori.
  const payload = JSON.stringify(await getMeteoSnapshot());
  const etag = '"' + createHash('sha256').update(payload).digest('hex').slice(0,24) + '"';
  res.set('Cache-Control','no-store, private').set('ETag',etag);
  if(_req.get('If-None-Match')===etag)return res.status(304).end();
  res.type('json').send(payload);
});
router.get('/history', requireCapability('weather.history'), (req, res) => {
  const history = getMeteoHistory({
    metric: req.query.metric,
    station: req.query.station,
    hours: Number(req.query.hours || 48)
  });
  if (!history) return res.status(400).json({ error: 'Parametri storico non validi' });
  res.set('Cache-Control', 'no-store, private').json(history);
});
export default router;

