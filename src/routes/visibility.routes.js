import { Router } from 'express';
import { getVisibility } from '../services/visibility.service.js';
import { getCpsmData } from '../services/cpsm-meteo.service.js';

const router = Router();
router.get('/', async (_req, res) => {
  // Due fonti indipendenti: il guasto di vePORTO non blocca il Comune.
  const [visibility, cpsm] = await Promise.all([getVisibility(), getCpsmData()]);
  res.set('Cache-Control', 'no-store, private').json({ ...visibility, cpsm });
});
export default router;
