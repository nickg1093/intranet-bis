import { Router } from 'express';
import { getVisibility } from '../services/visibility.service.js';
import { getCpsmData } from '../services/cpsm-meteo.service.js';
import { getMetarVisibility } from '../services/metar-visibility.service.js';
import { getMeteoHistory } from '../services/meteo-history.service.js';

const router = Router();
router.get('/', async (_req, res) => {
  // Tre fonti indipendenti: un guasto non blocca gli altri sensori.
  const [visibility, cpsm, metar] = await Promise.all([
    getVisibility(), getCpsmData(), getMetarVisibility()
  ]);
  res.set('Cache-Control', 'no-store, private').json({ ...visibility, cpsm, metar });
});
router.get('/history', (req, res) => {
  const history = getMeteoHistory({
    metric: req.query.metric,
    station: req.query.station,
    hours: Number(req.query.hours || 48)
  });
  if (!history) return res.status(400).json({ error: 'Parametri storico non validi' });
  res.set('Cache-Control', 'no-store, private').json(history);
});
export default router;
