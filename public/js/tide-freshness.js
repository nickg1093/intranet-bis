// Shared by API and PWA. Official observations: every 5 minutes, published
// about 3 minutes later. A successful HTTP check does not refresh a measure.
export const MAX_TIDE_AGE_MS = 15 * 60_000;
export const TIDE_HORIZONS = [24, 48, 72];
export function tideFreshness(observedAt, now = Date.now()) {
  const stamp = observedAt ? Date.parse(observedAt) : NaN;
  const age = now - stamp;
  if (!Number.isFinite(age) || age < -5 * 60_000) return { freshness:'unavailable', available:false, measurement_age_seconds:null };
  return { freshness:age > MAX_TIDE_AGE_MS ? 'stale' : age > 10 * 60_000 ? 'delayed' : 'fresh',
    available:age <= MAX_TIDE_AGE_MS, measurement_age_seconds:Math.max(0, Math.floor(age / 1000)) };
}
export function withTideFreshness(data, now = Date.now()) {
  const state = tideFreshness(Number.isFinite(data.livello_attuale) ? data.updated_at : null, now);
  const issueAge = now - Date.parse(data.forecast_updated_at);
  const forecastValid = Number.isFinite(issueAge) && issueAge >= -5 * 60_000 && issueAge <= 72 * 3_600_000;
  return { ...data, ...state, trend:state.available ? data.trend : null,
    forecast_available:Boolean(data.forecast_available && forecastValid),
    estremi:forecastValid ? (data.estremi || []).filter(point=>Date.parse(point.time)>now) : [],
    punti:forecastValid ? (data.punti || []) : (data.punti || []).filter(point=>point.tipo==='osservazione') };
}

// A restart can briefly return an older server archive. Keep the device's
// newer observation while still accepting a newer official forecast.
export function mergeTideSnapshots(previous, next) {
  if (!previous) return next;
  const olderMeasure = !previous.consulted && !next.consulted && previous.updated_at && Number.isFinite(previous.livello_attuale) &&
    (!next.updated_at || Date.parse(next.updated_at) < Date.parse(previous.updated_at));
  const olderForecast = previous.forecast_updated_at &&
    (!next.forecast_updated_at || Date.parse(next.forecast_updated_at) < Date.parse(previous.forecast_updated_at));
  const result = {...next};
  if (olderMeasure) for (const key of ['livello_attuale','updated_at','measurement_at','trend','source','consulted','consulted_at']) result[key] = previous[key];
  if (olderForecast) for (const key of ['forecast_updated_at','forecast_available','forecast_cached','forecast_source','forecast_source_url','forecast_license_url','forecast_covered_until','estremi','max_previsione_18h']) result[key] = previous[key];
  const observations = new Map([...(previous.punti || []), ...(next.punti || [])]
    .filter(point=>point.tipo==='osservazione').map(point=>[point.time,point]));
  result.punti = [...observations.values(), ...((olderForecast ? previous : next).punti || []).filter(point=>point.tipo==='previsione')]
    .filter(point=>point.tipo!=='osservazione' || Date.parse(point.time)>=Date.now()-6*3_600_000)
    .sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
  return result;
}
