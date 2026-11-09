import { Router } from 'express';
import { getTideData } from '../services/tide.service.js';

const router = Router();

router.get('/', async (req, res) => {
  const tide = await getTideData();
  res.json(tide);
});

export default router;