/** Calcola gli attraversamenti di soglia sulla curva pubblicata dall'API marea. */
import { tideFreshness } from './tide-freshness.js';
const MINUTE = 60_000;
const HOUR = 3_600_000;

function crossing(left, right, threshold) {
  if (right.value === left.value) return right.time;
  const fraction = Math.max(0, Math.min(1, (threshold - left.value) / (right.value - left.value)));
  return Math.round(left.time + fraction * (right.time - left.time));
}

export function evaluateTransit(tide, threshold, now = Date.now()) {
  if (!tide?.available || !tideFreshness(tide.updated_at, now).available || !Number.isFinite(tide.livello_attuale) || !Number.isFinite(threshold)) return null;
  const allowed = tide.livello_attuale <= threshold;
  const points = (tide.punti || []).map(point => ({
    time: Date.parse(point.time), value: Number(point.valore), type: point.tipo
  })).filter(point => Number.isFinite(point.time) && Number.isFinite(point.value));
  const observed = points.filter(point => point.type === 'osservazione' && point.time >= now - 6 * HOUR && point.time <= now)
    .sort((a, b) => a.time - b.time);
  let since = null;
  if (!allowed) {
    for (let index = 1; index < observed.length; index++) {
      const left = observed[index - 1], right = observed[index];
      if (right.time - left.time <= 20 * MINUTE && left.value <= threshold && right.value > threshold) {
        since = crossing(left, right, threshold);
      }
    }
  }
  const end = now + 2 * HOUR;
  const future = [{ time: now, value: tide.livello_attuale },
    ...points.filter(point => point.type === 'previsione' && point.time > now && point.time <= end)
      .sort((a, b) => a.time - b.time)];
  let change = null;
  for (let index = 1; index < future.length; index++) {
    const left = future[index - 1], right = future[index];
    const crosses = allowed ? left.value <= threshold && right.value > threshold : left.value > threshold && right.value <= threshold;
    if (crosses) { change = crossing(left, right, threshold); break; }
  }
  const covered = tide.forecast_available && Date.parse(tide.forecast_covered_until) >= end;
  return { allowed, since, change, changeKind: allowed ? 'superamento' : 'rientro', covered };
}
