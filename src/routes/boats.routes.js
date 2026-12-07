import { Router } from 'express';
import db from '../config/database.js';
import { getTideData } from '../services/tide.service.js';
import {authorization} from '../services/authorization-runtime.js';
import {authorizedTide} from '../services/tide-authorization.js';

const router = Router();
export function exposeBoat(boat) {
  const {attributes_json,...fields}=boat;
  let attributes=[];try{attributes=JSON.parse(attributes_json || '[]');}catch{}
  return {...fields,attributes:Array.isArray(attributes)?attributes.filter(item=>item.visible!==false):[]};
}
const BRIDGES = ['tronchetto', 'scomenzera', 'guglie'];

function transitForThreshold(tide, threshold) {
  if (threshold == null || !Number.isFinite(threshold) || !tide.available || !Number.isFinite(tide.livello_attuale)) return null;
  const future = tide.forecast_available
    ? tide.punti.filter(point => point.tipo === 'previsione' && new Date(point.time).getTime() <= Date.now() + 18 * 60 * 60 * 1000)
    : [];
  const firstExceedance = future.find(point => point.valore > threshold);
  const forecastCoversWindow = Boolean(tide.forecast_covered_until)
    && new Date(tide.forecast_covered_until).getTime() >= Date.now() + 18 * 60 * 60 * 1000;
  return {
    consentito_ora: tide.livello_attuale <= threshold,
    consentito_previsione: firstExceedance ? false : forecastCoversWindow ? true : null,
    primo_superamento: firstExceedance ? { time: firstExceedance.time, valore: firstExceedance.valore } : null,
    picco_18h: future.length ? Math.max(...future.map(point => point.valore)) : null
  };
}

function nextTwoHours(tide, threshold) {
  if (threshold == null || !Number.isFinite(threshold) || !tide.available) return null;
  if (tide.livello_attuale > threshold) return {
    consentito: false,
    primo_superamento: { time: tide.updated_at, valore: tide.livello_attuale }
  };
  if (!tide.forecast_available) return null;
  const end = Date.now() + 2 * 60 * 60 * 1000;
  const points = tide.punti.filter(point => point.tipo === 'previsione' && new Date(point.time).getTime() <= end);
  const exceeded = points.find(point => point.valore > threshold);
  const covered = new Date(tide.forecast_covered_until).getTime() >= end;
  return {
    consentito: exceeded ? false : covered ? true : null,
    primo_superamento: exceeded ? { time: exceeded.time, valore: exceeded.valore } : null
  };
}

function withTransit(boat, tide) {
  return {
    ...exposeBoat(boat),
    transito_attuale: tide.available ? Object.fromEntries(BRIDGES.map(key =>
      [key, boat[`soglia_${key}`] == null ? null : tide.livello_attuale <= boat[`soglia_${key}`]])) : null,
    previsione_tronchetto: transitForThreshold(tide, boat.soglia_tronchetto),
    previsione_scomenzera: transitForThreshold(tide, boat.soglia_scomenzera),
    previsione_guglie: transitForThreshold(tide, boat.soglia_guglie),
    prossime_due_ore: Object.fromEntries(BRIDGES.map(key => [key, nextTwoHours(tide, boat[`soglia_${key}`])]))
  };
}

router.get('/', async (req, res) => {
  // La lista condivisa contiene solo i dati stabili. La marea arriva una sola
  // volta al browser e i transiti sono calcolati lì: 73 schede non duplicano
  // la stessa previsione in ogni risposta e il server evita lavoro inutile.
  const boats = db.prepare('SELECT * FROM boats ORDER BY nome COLLATE NOCASE ASC').all();
  const id=req.user.id;
  res.set('Cache-Control','private, no-store');
  res.json(boats.filter(boat=>authorization.decide(id,'fleet.list',String(boat.id)).effective).map(boat=>{
    const detail=authorization.decide(id,'fleet.detail',String(boat.id)).effective;
    return detail?{...exposeBoat(boat),detail_available:true}:{id:boat.id,nome:boat.nome,detail_available:false};
  }));
});

router.get('/:id', async (req, res) => {
  const boat = db.prepare('SELECT * FROM boats WHERE id = ?').get(req.params.id);
  if (!boat) return res.status(404).json({ error: 'Imbarcazione non trovata.' });
  const canRead=()=>authorization.decide(req.user.id,'fleet.detail',String(boat.id)).effective;
  if(!canRead())return res.status(403).json({error:'Scheda non autorizzata.',code:'CAPABILITY_DENIED'});
  const tide = await getTideData();
  if(!canRead())return res.status(403).json({error:'Scheda non autorizzata.',code:'CAPABILITY_DENIED'});
  res.set('Cache-Control','private, no-store').json({ boat: withTransit(boat, tide), tide:authorizedTide(req.user.id,tide) });
});

export { transitForThreshold, nextTwoHours };
export default router;
