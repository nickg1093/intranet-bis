import { evaluateTransit } from './transit.js';

export const BRIDGES = [['tronchetto','Tronchetto'],['scomenzera','Scomenzera'],['guglie','Guglie']];
export function boatPassages(boat) {
  const known = new Map(BRIDGES);
  for (const key of Object.keys(boat || {})) if (key.startsWith('soglia_') && !known.has(key.slice(7))) {
    const name = key.slice(7).replaceAll('_',' ');
    known.set(key.slice(7),name.charAt(0).toLocaleUpperCase('it')+name.slice(1));
  }
  return [...known];
}
export function thresholdValue(value) {
  if (value == null || (typeof value === 'string' && !value.trim()) || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
const clock = value => new Date(value).toLocaleTimeString('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit'});
export function transitSignals(tide, rawThreshold, now = Date.now()) {
  const threshold = thresholdValue(rawThreshold);
  const state = threshold === null ? null : evaluateTransit(tide,threshold,now);
  const unknown = {color:'gray',short:'Incerto',label:threshold === null ? 'Soglia non indicata' : 'Misura assente o non aggiornata'};
  if (!state) return {now:unknown,future:unknown,threshold};
  const current = {color:state.allowed ? 'green':'red',short:state.allowed ? 'Entro':'Oltre',
    label:state.allowed ? 'Livello entro soglia':'Livello oltre soglia'};
  if (state.since && !state.allowed) current.label += ' · superamento dalle '+clock(state.since);
  // A partial curve never earns green. A known crossing remains informative,
  // but is explicitly marked as a partial forecast in its accessible label.
  const issue = Date.parse(tide.forecast_updated_at), age = now-issue;
  const validForecast = tide.forecast_available && Number.isFinite(issue) && age>=-5*60_000 && age<=72*3_600_000;
  let future = {color:'gray',short:'Incerto',label:'Previsione delle prossime due ore incompleta o non disponibile'};
  if (validForecast && state.changes.length) {
    const action = state.changeKind === 'superamento' ? 'Supera':'Rientra';
    future = {color:'amber',short:action+' '+clock(state.change),label:(state.changeKind === 'superamento' ? 'Superamento previsto':'Rientro previsto')+' alle '+clock(state.change)+(state.covered?'':' · previsione parziale'),time:state.change,
      partial:!state.covered, changes:state.changes.map(({time,kind})=>({time,label:`${kind === 'superamento' ? 'Superamento previsto' : 'Rientro in soglia previsto'} alle ${clock(time)}`}))};
  } else if (validForecast && state.covered) future = {color:state.allowed?'green':'red',short:state.allowed?'Entro':'Oltre',
    label:state.allowed?'Nessun superamento previsto nelle prossime due ore':'Livello oltre soglia nelle prossime due ore'};
  return {now:current,future,threshold};
}
