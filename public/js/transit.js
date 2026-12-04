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
  const points = (tide.punti || []).filter(point => point.valore != null &&
    typeof point.valore !== 'boolean' && String(point.valore).trim() !== '').map(point => ({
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
  const predicted = points.filter(point => point.type === 'previsione' && point.time > now).sort((a,b)=>a.time-b.time);
  const future = [{time:now,value:tide.livello_attuale}, ...predicted.filter(point=>point.time<=end)];
  const after = predicted.find(point=>point.time>end), last=future.at(-1);
  if (last.time<end && after && after.time-last.time<=30*MINUTE) future.push({time:end,
    value:last.value+(after.value-last.value)*(end-last.time)/(after.time-last.time)});
  const changes = [];
  for (let index = 1; index < future.length; index++) {
    const left = future[index - 1], right = future[index];
    if (right.time-left.time>30*MINUTE) continue;
    const above = right.value > threshold;
    if ((left.value > threshold) === above) continue;
    const time = crossing(left, right, threshold);
    const kind = above ? 'superamento' : 'rientro';
    // Un contatto istantaneo con la soglia non apre una finestra di rientro.
    if (changes.at(-1)?.time === time && changes.at(-1).kind !== kind) changes.pop();
    else changes.push({ time, kind });
  }
  const covered = tide.forecast_available && Date.parse(tide.forecast_covered_until)>=end && future.at(-1).time>=end &&
    future.every((point,index)=>!index || point.time-future[index-1].time<=30*MINUTE);
  return { allowed, since, change:changes[0]?.time ?? null, changeKind:changes[0]?.kind ?? null, changes, covered };
}
