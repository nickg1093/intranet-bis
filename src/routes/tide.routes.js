import { Router } from 'express';
import {authorizedTide} from '../services/tide-authorization.js';
import {authorization} from '../services/authorization-runtime.js';
import {requirePrivacy} from '../services/privacy.js';
import { createHash } from 'node:crypto';
import { getTideData } from '../services/tide.service.js';
import { TIDE_HORIZONS } from '../../public/js/tide-freshness.js';

const router = Router();
router.use(requirePrivacy('operational'));
router.use((req,res,next)=>{if(!authorization.decide(req.user.id,'tide.read').effective&&!authorization.decide(req.user.id,'tide.history').effective)return res.status(403).json({error:'Operazione non autorizzata.',code:'CAPABILITY_DENIED'});next();});
// Il controllo minuto per minuto trasferisce solo un identificatore breve.
// La curva completa parte soltanto quando misura o previsione cambiano.
const versionOf = tide => createHash('sha256').update(JSON.stringify({
  chartHorizon: TIDE_HORIZONS.at(-1),
  available: tide.available, freshness:tide.freshness, level: tide.livello_attuale,
  trend: tide.trend,
  observed: tide.updated_at, forecast: tide.forecast_updated_at,
  forecastCached: tide.forecast_cached, forecastSource:tide.forecast_source, source: tide.source,
  consulted:tide.consulted, consultedAt:tide.consulted_at,
  extrema: tide.estremi?.map(point => [point.time, point.valore]),
  history: tide.punti?.filter(point => point.tipo === 'osservazione').map(point => [point.time, point.valore])
})).digest('hex').slice(0, 16);

router.get('/version', async (req, res) => {
  const tide = authorizedTide(req.user.id,await getTideData());
  if(!tide)return res.status(403).json({error:'Operazione non autorizzata.',code:'CAPABILITY_DENIED'});
  res.set('Cache-Control', 'no-store, private').json({ version:versionOf(tide), checked_at:tide.checked_at ?? null, source_error:Boolean(tide.error) });
});

router.get('/', async (req, res) => {
  const tide = authorizedTide(req.user.id,await getTideData());
  if(!tide)return res.status(403).json({error:'Operazione non autorizzata.',code:'CAPABILITY_DENIED'});
  res.set('Cache-Control', 'no-store, private').json({ ...tide, version: versionOf(tide) });
});

export default router;
