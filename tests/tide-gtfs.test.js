import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

const testDirectory = mkdtempSync(path.join(os.tmpdir(), 'intranet-bis-tests-'));
process.env.NODE_ENV = 'test';
process.env.DB_PATH = path.join(testDirectory, 'test.sqlite');
process.env.GITHUB_TOKEN = '';
process.env.GITHUB_DATA_REPO = '';
process.env.DATA_ENCRYPTION_KEY = '';
const [{ tideInternals, getTideData, trendOf }, { getDepartures }, { default: db }, { nextTwoHours }] = await Promise.all([
  import('../src/services/tide.service.js'),
  import('../src/services/gtfs.service.js'),
  import('../src/config/database.js'),
  import('../src/routes/boats.routes.js')
]);
after(() => {
  db.close();
  rmSync(testDirectory, { recursive: true, force: true });
});

test('interpreta la data del Centro Maree come ora solare UTC+1 e converte metri in centimetri', () => {
  assert.equal(tideInternals.parseSourceDate('2026-07-01 10:00:00').toISOString(), '2026-07-01T09:00:00.000Z');
  assert.equal(tideInternals.valueInCentimetres('-0.13 m', 100), -13);
  assert.equal(tideInternals.valueInCentimetres('-999', 100), null);
});

test('mantiene gli estremi ufficiali e termina all’ultima previsione disponibile', () => {
  const now = new Date('2026-11-09T08:00:00Z');
  const issued = '2026-11-09 09:00:00';
  const rows = [
    ['2026-11-09 11:00:00', '78.26', 'max'],
    ['2026-11-09 15:00:00', '21.04', 'min'],
    ['2026-11-09 19:00:00', '82.75', 'max'],
    ['2026-11-09 23:00:00', '18.25', 'min'],
    ['2026-11-10 07:00:00', '85.00', 'max']
  ].map(([time, value, type]) => ({ DATA_PREVISIONE: issued, DATA_ESTREMALE: time, VALORE: value, TIPO_ESTREMALE: type }));
  const forecast = tideInternals.parseForecast(rows, now);
  assert.equal(forecast.length, 5);
  assert.deepEqual(forecast.slice(0, 4).map(point => point.type), ['max', 'min', 'max', 'min']);
  assert.equal(forecast[0].value, 78.26);
  const chart = tideInternals.makePoints({ observedAt: now, level: 65 }, forecast, now.getTime());
  assert.equal(chart.forecastCoveredUntil, forecast.at(-1).time.getTime());
  const future = chart.points.filter(point => point.tipo === 'previsione');
  assert.equal(+future.at(-1).time, +forecast.at(-1).time);
  assert.ok(future.some(point => point.estremo && +point.time === +forecast.at(-1).time));
});

test('il grafico campiona fino a 72 ore anche se il bollettino prosegue oltre', () => {
  const hour = 3_600_000, now = Date.parse('2026-11-09T08:00:00Z');
  const forecast = [2.1, 8, 14, 20, 26, 32, 38, 44, 50, 56, 62, 68, 74, 80].map((offset, index) => ({
    time: new Date(now + offset * hour), value: index % 2 ? 10 : 80
  }));
  const chart = tideInternals.makePoints(null, forecast, now);
  assert.equal(chart.forecastCoveredUntil, +forecast.at(-1).time);
  const future = chart.points.filter(point => point.tipo === 'previsione');
  assert.equal(+future[0].time, +forecast[0].time);
  assert.equal(+future.at(-1).time, now + 72 * hour);
  assert.ok(future.some(point => point.estremo && +point.time === now + 68 * hour));
  assert.ok(future.slice(1).every((point, index) => +point.time - +future[index].time <= hour / 2));
});

test('la curva interpolata passa per ogni estremo senza la spezzata lineare', () => {
  const anchors = [
    { time: new Date('2026-11-09T00:00:00Z'), value: 0 },
    { time: new Date('2026-11-09T04:00:00Z'), value: 80 }
  ];
  assert.equal(tideInternals.interpolate(anchors, Date.parse('2026-11-09T00:00:00Z')), 0);
  assert.equal(tideInternals.interpolate(anchors, Date.parse('2026-11-09T04:00:00Z')), 80);
  assert.ok(tideInternals.interpolate(anchors, Date.parse('2026-11-09T01:00:00Z')) < 20);
});

test('la tendenza in cm/h deriva da almeno tre misure in quindici minuti', () => {
  const base = Date.parse('2026-11-15T12:00:00Z');
  const readings = [0, 10, 20, 30].map((minute, index) =>
    ({ time: new Date(base + minute * 60_000), valore: 50 + index * 2 }));
  assert.deepEqual(trendOf(readings), { dir: 'up', rate: 12, basis: 'osservato' });
  assert.equal(trendOf(readings.slice(-2)), null);
  assert.equal(trendOf(readings.map(point => ({ ...point, valore: 50 }))).dir, 'steady');
});

test('ricostruisce le misure delle ultime 24 ore dalla tabella ufficiale', () => {
  const html = '<table><tr><th>Data</th></tr><tr><td>2026-11-09 06:00:00</td><td>0.42</td><td>13.0</td></tr><tr><td>2026-11-09 06:05:00</td><td>0.43</td><td>13.0</td></tr></table>';
  const rows = tideInternals.parseRecentHistory(html, Date.parse('2026-11-09T08:00:00Z'));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(row => row.level), [42, 43]);
  assert.equal(rows[0].observedAt.toISOString(), '2026-11-09T05:00:00.000Z');
});

test('legge il CSV ufficiale di sei mesi senza estendere artificialmente la storia', () => {
  const csv = 'Data;P. Salute Liv.Idrom. medio 1m;P. Salute Temp. Acqua\n2026-11-10 22:55:00;0.72;13.0\n2026-11-10 23:00:00;0.73;13.0\n';
  const rows = tideInternals.parseRecentCsv(csv, Date.parse('2026-11-11T05:00:00Z'));
  assert.equal(rows.length, 2);
  assert.equal(rows[1].level, 73);
  assert.equal(rows[1].observedAt.toISOString(), '2026-11-10T22:00:00.000Z');
  assert.equal(tideInternals.parseRecentCsv(csv, Date.parse('2026-11-13T05:00:00Z')).length, 0);
});

test('usa la misura recente e il bollettino cifrato dopo un riavvio o un guasto delle fonti', async () => {
  const now = Date.now();
  const forecast = [3, 9].map((hours, index) => ({
    DATA_PREVISIONE: new Date(now - 36 * 60 * 60 * 1000).toISOString(),
    DATA_ESTREMALE: new Date(now + hours * 60 * 60 * 1000).toISOString(),
    VALORE: String(index ? 23 : 92), TIPO_ESTREMALE: index ? 'min' : 'max'
  }));
  db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run('tide_forecast_official_v1', JSON.stringify(forecast));
  db.prepare('INSERT INTO tide_observations (observed_at, value_cm) VALUES (?, ?)')
    .run(new Date(now - 5 * 60 * 1000).toISOString(), 63);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('Rete non disponibile'); };
  try {
    const result = await getTideData({ force: true });
    assert.equal(result.available, true);
    assert.equal(result.livello_attuale, 63);
    assert.equal(result.forecast_available, true);
    assert.equal(result.forecast_cached, true);
    assert.equal(result.estremi.length, 2);
    assert.ok(result.punti.some(point => point.tipo === 'previsione'));
  } finally { globalThis.fetch = originalFetch; }
});

test('il transito nelle due ore include la misura attuale e distingue la previsione assente', () => {
  const now = Date.now();
  const tide = { available: true, forecast_available: false, livello_attuale: 85, updated_at: new Date(now).toISOString(), punti: [] };
  assert.equal(nextTwoHours(tide, 80).consentito, false);
  assert.equal(nextTwoHours({ ...tide, livello_attuale: 70 }, 80), null);
  const future = { ...tide, livello_attuale: 70, forecast_available: true,
    forecast_covered_until: new Date(now + 3 * 60 * 60 * 1000).toISOString(),
    punti: [{ tipo: 'previsione', time: new Date(now + 60 * 60 * 1000).toISOString(), valore: 85 }] };
  assert.equal(nextTwoHours(future, 80).consentito, false);
});

test('raggruppa le partenze in corse e separa l’arrivo finale', () => {
  const result = getDepartures('2026-11-09');
  assert.equal(result.available, true);
  assert.ok(result.trips.length > 0);
  assert.ok(result.trips.every(trip => trip.stops.length > 0));
  assert.equal(result.departureCount, result.trips.reduce((sum, trip) => sum + trip.stops.length, 0));
  assert.ok(result.trips.every(trip => trip.stops.every(stop => /^\d{1,3}:\d{2}:\d{2}$/.test(stop.time))));
  assert.ok(result.trips.some(trip => trip.terminus?.timeType === 'arrivo'));
});
