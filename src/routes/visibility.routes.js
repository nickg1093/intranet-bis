import { Router } from 'express';
import { getVisibility } from '../services/visibility.service.js';

const router = Router();
router.get('/', async (_req, res) => {
  const data = await getVisibility();
  res.set('Cache-Control', 'no-store, private').json(data);
});
export default router;
