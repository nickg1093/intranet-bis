import db from '../config/database.js';

let tideCache = { timestamp: 0, data: null };

export async function getTideData() {
  const now = Date.now();
  if (tideCache.data && (now - tideCache.timestamp < 300000)) {
    return tideCache.data;
  }

  try {
    const response = await fetch('https://dati.venezia.it/sites/default/files/opendata/livello/DatiCentroMaree.json');
    if (!response.ok) throw new Error('Impossibile contattare Centro Maree');
    const rawData = await response.json();

    const processed = parseMareeData(rawData);
    tideCache = { timestamp: now, data: processed };
    return processed;
  } catch (err) {
    console.warn('Fallback dati marea locali o simulati:', err.message);
    if (tideCache.data) {
      return { ...tideCache.data, available: false, forecast_available: false };
    }
    return generateFallbackTideData();
  }
}

function parseMareeData(rawData) {
  const currentTime = new Date();
  const historyStart = new Date(currentTime.getTime() - 6 * 3600 * 1000);
  const forecastEnd = new Date(currentTime.getTime() + 18 * 3600 * 1000);

  const points = (rawData || []).map(d => ({
    time: d.DATA || d.data,
    valore: parseFloat(d.VALORE || d.valore || 0)
  })).filter(p => {
    const t = new Date(p.time);
    return Number.isFinite(t.getTime()) && Number.isFinite(p.valore) && t >= historyStart && t <= forecastEnd;
  }).sort((a, b) => new Date(a.time) - new Date(b.time));

  if (points.length === 0) return generateFallbackTideData();

  const currentPoints = points.filter(p => new Date(p.time) <= currentTime);
  if (currentPoints.length === 0) return generateFallbackTideData();
  const forecastPoints = points.filter(p => new Date(p.time) > currentTime);
  const currentPoint = currentPoints[currentPoints.length - 1];

  return {
    available: true,
    forecast_available: forecastPoints.length > 0,
    livello_attuale: currentPoint.valore,
    max_previsione_18h: forecastPoints.length ? Math.max(...forecastPoints.map(p => p.valore)) : null,
    punti: points,
    updated_at: new Date().toISOString()
  };
}

function generateFallbackTideData() {
  const now = Date.now();
  const punti = [];
  for (let i = -6; i <= 18; i++) {
    const t = new Date(now + i * 3600 * 1000);
    const val = Math.round(30 + 45 * Math.sin((t.getHours() + t.getMinutes()/60) * Math.PI / 6));
    punti.push({
      time: t.toISOString(),
      valore: val
    });
  }
  const attuale = punti.find(p => new Date(p.time) >= new Date())?.valore || 35;
  const max18 = Math.max(...punti.map(p => p.valore));

  return {
    available: false,
    forecast_available: false,
    livello_attuale: attuale,
    max_previsione_18h: max18,
    punti,
    updated_at: new Date().toISOString()
  };
}
