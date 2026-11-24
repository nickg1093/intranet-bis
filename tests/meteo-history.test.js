import test from 'node:test';
import { historyExtrema, extremaFor, cardinalPoint, windDirectionLabel } from '../public/js/meteo-history-stats.js';
import assert from 'node:assert/strict';
import {
  METEO_HISTORY_HOURS, historyRowsFromSources, findFiveMinuteGaps,
  saveMeteoObservations, getMeteoHistory
} from '../src/services/meteo-history.service.js';

const now = Date.parse('2026-11-21T17:00:00Z');
const recent = new Date(now - 5 * 60_000).toISOString();
const old = new Date(now - 49 * 3600_000).toISOString();

test('storico meteo: finestra mobile di quarantotto ore', () => {
  assert.equal(METEO_HISTORY_HOURS, 48);
  assert.equal(getMeteoHistory({ metric: 'vento', station: 'San Giorgio', hours: 3 })?.hours, 3);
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

test('minimi e massimi ogni misura con timestamp originali, esclusi null e valori mancanti', () => {
  const t1 = '2026-11-21T10:00:00Z';
  const t2 = '2026-11-21T11:00:00Z';
  const t3 = '2026-11-21T12:00:00Z';
  const records = [
    { time: t1, value: 4, gust: 12, direction: 280 },
    { time: t2, value: 2, gust: null, direction: 95 },
    { time: t3, value: 9, gust: 18, direction: 340 }
  ];
  const stats = historyExtrema({ metric: 'vento', unit: 'km/h', points: records });
  assert.deepEqual(stats.map(s => s.label), ['Velocità media', 'Raffica']);
  assert.deepEqual(stats.map(s => [s.min?.value, s.max?.value]), [[2, 9], [12, 18]]);
  assert.equal(stats[0].min.time, t2);
  assert.equal(stats[0].min.direction, 95);
  assert.equal(stats[0].max.direction, 340);
  assert.equal(stats[1].min.time, t1);
  assert.equal(stats[1].min.direction, 280);
  assert.equal(stats[1].max.direction, 340);
  assert.equal(extremaFor([{ time: t1, gust: null }], 'gust').count, 0);
  assert.equal(extremaFor([], 'value').max, null);
});

test('visibilità: anche 0 metri è un minimo valido', () => {
  const stats = historyExtrema({ metric: 'visibilita', unit: 'm', points: [
    { time: '2026-11-21T10:00:00Z', value: 0 },
    { time: '2026-11-21T11:00:00Z', value: 1300 }
  ] });
  assert.equal(stats.length, 1);
  assert.equal(stats[0].min.value, 0);
  assert.equal(stats[0].max.value, 1300);
});

test('punto cardinale a 16 direzioni e angoli limite', () => {
  const cases = [
    [0, 'N'], [11.24, 'N'], [11.25, 'NNE'], [45, 'NE'],
    [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SO'],
    [270, 'O'], [315, 'NO'], [348.75, 'N'], [360, 'N']
  ];
  for (const [degrees, point] of cases) assert.equal(cardinalPoint(degrees), point);
  assert.equal(windDirectionLabel(270), '270° (O)');
  assert.equal(windDirectionLabel(95), '95° (E)');
  assert.equal(windDirectionLabel(null), '—');
  assert.equal(cardinalPoint(-1), null);
});

test('valore identico con nuovo timestamp viene salvato; ripetere stesso timestamp non duplica', () => {
  const station = 'METEO-HISTORY-SAME-VALUE-DIFFERENT-TIMESTAMP';
  const at1 = new Date(now - 12 * 60_000).toISOString();
  const at2 = new Date(now - 7 * 60_000).toISOString();
  const measurement = observedAt => ({
    source: 'cpsm', metric: 'vento', station, observedAt,
    value: 10.8, gust: 18, direction: 67
  });
  const first = saveMeteoObservations([measurement(at1)], now);
  const second = saveMeteoObservations([measurement(at2)], now);
  const duplicate = saveMeteoObservations([measurement(at2)], now);
  assert.equal(first.inserted, 1);
  assert.equal(second.inserted, 1);
  assert.equal(duplicate.inserted, 0);
  const points = getMeteoHistory({ metric: 'vento', station, hours: 6, now }).points;
  assert.deepEqual(points.map(point => point.time), [at1, at2]);
  assert.deepEqual(points.map(point => point.value), [10.8, 10.8]);
});

test('letture consecutive dello stesso valore hanno timestamp diversi anche nel parser storico', () => {
  const at1 = new Date(now - 12 * 60_000).toISOString();
  const at2 = new Date(now - 7 * 60_000).toISOString();
  const sourceReading = ultimoDato => ({
    nome: 'Misericordia', velocitaKmh: 9.4, rafficaKmh: 13.2,
    direzione: 247, ultimoDato, stale: false
  });
  const first = historyRowsFromSources({ stazioni: [] },
    { categorie: { vento: [sourceReading(at1)] } }, now);
  const second = historyRowsFromSources({ stazioni: [] },
    { categorie: { vento: [sourceReading(at2)] } }, now);
  assert.equal(first[0].value, second[0].value);
  assert.notEqual(first[0].observedAt, second[0].observedAt);
});


test('buchi CPSM fra due misurazioni non si nascondono né si interpolano', () => {
  const a='2026-11-21T16:00:00.000Z';
  const b='2026-11-21T16:10:00.000Z';
  const c='2026-11-21T16:15:00.000Z';
  assert.deepEqual(findFiveMinuteGaps([{time:a},{time:b},{time:c}]),
    [{from:a,to:b,missing:1}]);
  assert.deepEqual(findFiveMinuteGaps([{time:a},{time:'2026-11-21T16:05:00.000Z'},{time:b}]),[]);
  const station='METEO-TEST-GAP-ONLY';
  saveMeteoObservations([
    {source:'cpsm',metric:'vento',station,observedAt:a,value:9,gust:12,direction:250},
    {source:'cpsm',metric:'vento',station,observedAt:b,value:9,gust:12,direction:250}
  ],now);
  const history=getMeteoHistory({metric:'vento',station,hours:3,now});
  assert.equal(history.expectedCadenceMinutes,5);
  assert.equal(history.gaps.length,1);
  assert.equal(history.gaps[0].missing,1);
});
