import { Router } from 'express';
import { createHash } from 'node:crypto';
import { getTideData } from '../services/tide.service.js';

const router = Router();
// Il controllo minuto per minuto trasferisce solo un identificatore breve.
// La curva completa parte soltanto quando misura o previsione cambiano.
const versionOf = tide => createHash('sha256').update(JSON.stringify({
  available: tide.available, level: tide.livello_attuale,
  observed: tide.updated_at, forecast: tide.forecast_updated_at,
  extrema: tide.estremi?.map(point => [point.time, point.valore])
})).digest('hex').slice(0, 16);

router.get('/version', async (req, res) => {
  const tide = await getTideData();
  res.set('Cache-Control', 'no-store, private').json({ version: versionOf(tide) });
});

router.get('/', async (req, res) => {
  const tide = await getTideData();
  res.set('Cache-Control', 'no-store, private').json({ ...tide, version: versionOf(tide) });
});

export default router;
