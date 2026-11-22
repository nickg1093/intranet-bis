import test from 'node:test';
import assert from 'node:assert/strict';
import {
  METEO_HISTORY_HOURS, historyRowsFromSources,
  saveMeteoObservations, getMeteoHistory
} from '../src/services/meteo-history.service.js';

const now = Date.parse('2026-11-21T17:00:00Z');
const recent = new Date(now - 5 * 60_000).toISOString();
const old = new Date(now - 49 * 3600_000).toISOString();

test('storico meteo: finestra mobile di quarantotto ore', () => {
  assert.equal(METEO_HISTORY_HOURS, 48);
  assert.equal(getMeteoHistory({ metric: 'vento', station: 'San Giorgio', hours: 3 }), null);
  assert.equal(getMeteoHistory({ metric: 'vento', station: 'San Giorgio', hours: 48 })?.hours, 48);
});

test('raccoglie misure reali con timestamp della fonte e ignora valori stale', () => {
  const vis = { stazioni: [
    { nome: 'San Servolo', visibilita: 0, ultimoDato: recent, stale: false },
    { nome: 'Marittima', visibilita: 800, ultimoDato: old, stale: true }
  ] };
  const cpsm = { categorie: {
    vento: [{ nome: 'San Giorgio', velocitaKmh: 12.2, rafficaKmh: 18.4,
      direzione: 110, ultimoDato: recent, stale: false }],
    temparia: [{ nome: 'Palazzo Cavalli', valore: null, ultimoDato: recent, stale: true }]
  } };
  const rows = historyRowsFromSources(vis, cpsm, now);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => r.metric), ['visibilita', 'vento']);
  assert.equal(rows[0].value, 0);
  assert.equal(rows[0].observedAt, recent);
  assert.equal(rows[1].gust, 18.4);
  assert.equal(rows[1].direction, 110);
});

test('salva una volta per misura e scarta campioni oltre 48 ore', () => {
  const station = 'METEO-HISTORY-TEST-ISOLATED';
  const rows = [
    { source: 'cpsm', metric: 'vento', station, observedAt: recent, value: 12.4, gust: 19, direction: 90 },
    { source: 'cpsm', metric: 'vento', station, observedAt: old, value: 9, gust: 14, direction: 120 }
  ];
  const first = saveMeteoObservations(rows, now);
  assert.ok(first.inserted >= 1);
  saveMeteoObservations(rows, now);
  const recentPoints = getMeteoHistory({ metric: 'vento', station, hours: 48, now }).points;
  assert.equal(recentPoints.length, 1);
  assert.equal(recentPoints[0].value, 12.4);
  assert.equal(recentPoints[0].gust, 19);
  assert.equal(recentPoints[0].direction, 90);
});

test('una lettura di 24 ore resta consultabile nello storico di 48 ore', () => {
  const station = 'METEO-HISTORY-TEST-48H';
  const observedAt = new Date(now - 24 * 3600_000).toISOString();
  const result = saveMeteoObservations([{
    source: 'veporto', metric: 'visibilita', station, observedAt,
    value: 750, gust: null, direction: null
  }], now);
  assert.equal(result.inserted, 1);
  assert.equal(getMeteoHistory({ metric: 'visibilita', station, hours: 48, now }).points.length, 1);
  assert.equal(getMeteoHistory({ metric: 'visibilita', station, hours: 12, now }).points.length, 0);
});
