import { Router } from 'express';
import db from '../config/database.js';
import { getTideData } from '../services/tide.service.js';

const router = Router();

router.get('/', async (req, res) => {
  const boats = db.prepare('SELECT * FROM boats ORDER BY nome ASC').all();
  const tide = await getTideData();

  const result = boats.map(boat => {
    const att = tide.livello_attuale;
    const max18 = tide.max_previsione_18h;

    const okTronchettoNow = tide.available ? att <= boat.soglia_tronchetto : null;
    const okScomenzeraNow = tide.available ? att <= boat.soglia_scomenzera : null;

    const okTronchetto18h = tide.forecast_available ? max18 <= boat.soglia_tronchetto : null;
    const okScomenzera18h = tide.forecast_available ? max18 <= boat.soglia_scomenzera : null;

    return {
      ...boat,
      transito_attuale: tide.available ? {
        tronchetto: okTronchettoNow,
        scomenzera: okScomenzeraNow
      } : null,
      transito_previsione_18h: tide.forecast_available ? {
        tronchetto: okTronchetto18h,
        scomenzera: okScomenzera18h
      } : null
    };
  });

  res.json(result);
});

router.get('/:id', async (req, res) => {
  const boat = db.prepare('SELECT * FROM boats WHERE id = ?').get(req.params.id);
  if (!boat) return res.status(404).json({ error: 'Imbarcazione non trovata.' });

  const tide = await getTideData();
  res.json({ boat, tide });
});

export default router;
