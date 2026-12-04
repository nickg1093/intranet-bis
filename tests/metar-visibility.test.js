import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeMetarVisibility, decodeMetarWind, parseLipzMetar,
  getMetarVisibility, resetMetarForTest, LIPZ_STATION
} from '../src/services/metar-visibility.service.js';
import { meteoAlert } from '../public/js/meteo-alerts.js';
import { historyExtrema } from '../public/js/meteo-history-stats.js';
import { saveMeteoObservations, getMeteoHistory } from '../src/services/meteo-history.service.js';

const now = Date.parse('2026-11-22T12:00:00Z');
const metar = (rawOb, obsTime = '2026-11-22T11:50:00Z') =>
  ({ icaoId: 'LIPZ', rawOb, obsTime });

test('METAR LIPZ: distingue 9999 e CAVOK da visibilità esatta', () => {
  for (const term of ['9999', 'CAVOK']) {
    const result = decodeMetarVisibility('METAR LIPZ 221150Z 05006KT ' + term + ' NSC 12/08 Q1020=');
    assert.equal(result.visibilita, 10000);
    assert.equal(result.limiteInferiore, true);
    assert.equal(result.codice, term);
  }
  assert.deepEqual(decodeMetarVisibility('LIPZ 221150Z VRB02KT 0350 BR BKN002 11/10 Q1015'),
    { visibilita: 350, limiteInferiore: false, codice: '0350' });
  assert.deepEqual(decodeMetarVisibility('LIPZ 221150Z 00000KT 0000 FG VV001 03/03 Q1018'),
    { visibilita: 50, limiteSuperiore: true, codice: '0000' });
  assert.equal(decodeMetarVisibility('LIPZ 221150Z 05006KT //// NSC'), null);
  assert.equal(decodeMetarVisibility('LIPZ 221150Z 05006KT NSC 12/08 Q1020'), null);
});

test('nessuna lettura METAR di aeroporto diverso, vecchia o con timestamp futuro', () => {
  const data = parseLipzMetar([metar('LIPZ 221150Z 05006KT 9999', '2026-11-22T11:50:00Z')], now);
  assert.equal(data.nome, LIPZ_STATION);
  assert.equal(data.visibilita, 10000);
  assert.equal(data.stale, false);
  assert.equal(parseLipzMetar([metar('LIPZ 221000Z 05006KT 9999', '2026-11-22T10:00:00Z')], now).stale, true);
  assert.equal(parseLipzMetar([{ icaoId: 'LIPH', rawOb: 'LIPH 221150Z 05006KT 9999', obsTime: '2026-11-22T11:50:00Z' }], now).visibilita, null);
});

test('cache METAR: una interrogazione per ciclo di 5 minuti', async () => {
  resetMetarForTest();
  let calls = 0;
  const fetchFn = async () => {
    calls++;
    return new Response(JSON.stringify([metar('LIPZ 221150Z 05006KT CAVOK')]), { status: 200 });
  };
  const [a,b] = await Promise.all([
    getMetarVisibility({ fetchFn, now }), getMetarVisibility({ fetchFn, now })
  ]);
  assert.equal(calls, 1);
  assert.equal(a.stazioni[0].visibilita, 10000);
  assert.deepEqual(a.stazioni, b.stazioni);
  await getMetarVisibility({ fetchFn, now: now + 60_000 });
  assert.equal(calls, 1);
  resetMetarForTest();
});

test('storico METAR: stesso valore con nuovi timestamp è conservato e qualificato', () => {
  const first = new Date(now - 20 * 60_000).toISOString();
  const second = new Date(now - 15 * 60_000).toISOString();
  const reading = time => ({
    source: 'metar', metric: 'visibilita', station: LIPZ_STATION,
    observedAt: time, value: 10000, qualifier: 'lower', code: '9999'
  });
  saveMeteoObservations([reading(first)], now);
  saveMeteoObservations([reading(second)], now);
  assert.equal(saveMeteoObservations([reading(second)], now).inserted, 0);
  const data = getMeteoHistory({ metric: 'visibilita', station: LIPZ_STATION, hours: 6, now });
  const latest = data.points.filter(p => p.time === first || p.time === second);
  assert.equal(latest.length, 2);
  assert.ok(latest.every(p => p.lowerBound && !p.upperBound && p.value === 10000));
});

test('soglie warning: visibilità ≤150 m, vento >50 km/h', () => {
  assert.equal(meteoAlert('visibilita', 151), null);
  assert.ok(meteoAlert('visibilita', 150));
  assert.ok(meteoAlert('visibilita', 0));
  assert.equal(meteoAlert('vento', 50), null);
  assert.ok(meteoAlert('vento', 50.1));
  assert.equal(meteoAlert('visibilita', null), null);
  assert.equal(meteoAlert('vento', NaN), null);
});

test('METAR 9999/CAVOK: i limiti non producono falsi estremi esatti', () => {
  const points = [
    { time: '2026-11-22T11:30:00Z', value: 10000, lowerBound: true },
    { time: '2026-11-22T11:35:00Z', value: 10000, lowerBound: true }
  ];
  const limitsOnly = historyExtrema({ metric: 'visibilita', unit: 'm', points });
  assert.equal(limitsOnly[0].min, null);
  assert.equal(limitsOnly[0].max, null);
  const withExact = historyExtrema({ metric: 'visibilita', unit: 'm',
    points: [...points, { time: '2026-11-22T11:40:00Z', value: 250 }] });
  assert.equal(withExact[0].min.value, 250);
  assert.equal(withExact[0].max.value, 250);
});

test('METAR LIPZ: vento medio, raffica e direzione convertiti da nodi a km/h', () => {
  const reading = decodeMetarWind('METAR LIPZ 221150Z 27015G28KT 9999 FEW020 12/08 Q1020');
  assert.deepEqual(reading, {
    velocitaKmh: 27.8,
    rafficaKmh: 51.9,
    direzione: 270,
    direzioneVariabile: false,
    codiceVento: '27015G28KT'
  });
  const inMs = decodeMetarWind('LIPZ 221150Z 09005G10MPS 4000 BR');
  assert.equal(inMs.velocitaKmh, 18);
  assert.equal(inMs.rafficaKmh, 36);
  assert.equal(inMs.direzione, 90);
});

test('METAR: AUTO, vento variabile, calma e valori mancanti', () => {
  const variable = decodeMetarWind('METAR LIPZ 221150Z AUTO VRB03G07KT 3500 BR');
  assert.equal(variable.direzione, null);
  assert.equal(variable.direzioneVariabile, true);
  assert.equal(variable.velocitaKmh, 5.6);
  assert.equal(variable.rafficaKmh, 13);
  const calm = decodeMetarWind('LIPZ 221150Z 00000KT CAVOK');
  assert.equal(calm.velocitaKmh, 0);
  assert.equal(calm.rafficaKmh, null);
  assert.equal(calm.direzione, 0);
  assert.equal(decodeMetarWind('LIPZ 221150Z /////KT 9999'), null);
  assert.equal(decodeMetarWind('LIPH 221150Z 27010KT 9999'), null);
});

test('storico unificato: visibilità e vento LIPZ stessi timestamp, senza duplicati', () => {
  const observedAt = new Date(now - 13 * 60_000).toISOString();
  const vis = {
    source: 'metar', metric: 'visibilita', station: LIPZ_STATION,
    observedAt, value: 10_000, qualifier: 'lower', code: 'CAVOK'
  };
  const wind = {
    source: 'metar', metric: 'vento', station: LIPZ_STATION,
    observedAt, value: 27.8, gust: 51.9, direction: 270, code: '27015G28KT'
  };
  saveMeteoObservations([vis, wind], now);
  assert.equal(saveMeteoObservations([vis, wind], now).inserted, 0);
  const visibility = getMeteoHistory({ metric: 'visibilita', station: LIPZ_STATION, hours: 6, now });
  const vento = getMeteoHistory({ metric: 'vento', station: LIPZ_STATION, hours: 6, now });
  assert.ok(visibility.points.some(x => x.time === observedAt && x.lowerBound && x.value === 10_000));
  assert.ok(vento.points.some(x => x.time === observedAt &&
    x.value === 27.8 && x.gust === 51.9 && x.direction === 270));
});

