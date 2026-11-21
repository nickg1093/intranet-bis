import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCpsmTime, parseCpsmWind, parseCpsmData,
  getCpsmData, resetCpsmForTest } from '../src/services/cpsm-meteo.service.js';

const now = Date.parse('2026-11-21T15:00:00Z');
const instant = '2026-11-21 16:00:00';
const rows = (id, value, date = instant) =>
  [{ ID_stazione: String(id), data: date, valore: value }];
const source = {
  vento: rows(1039, '76 gradi, 5.5 m/s, 7.6 m/s'),
  pressione: rows(1026, '1013.7 hPa'),
  temparia: rows(1026, '8.5 °C'),
  umidita: rows(1026, '47 %'),
  radiazione: rows(1026, '0 W/mq'),
  tempacqua: rows(1025, '12.3 °C')
};

test('ora solare fissa UTC+1 anche quando Europa/Roma è in ora legale', () => {
  assert.equal(parseCpsmTime('2026-11-21 16:00:00'), '2026-11-21T15:00:00.000Z');
  assert.equal(parseCpsmTime('2026-07-21 16:00:00'), '2026-07-21T15:00:00.000Z');
  assert.equal(parseCpsmTime('2026-02-31 11:00:00'), null);
  assert.equal(parseCpsmTime('untrusted'), null);
});

test('vento San Giorgio JSON ufficiale: km/h, direzione e massimo', () => {
  const v = parseCpsmWind(source.vento, now);
  assert.equal(v.velocitaKmh, 19.8);
  assert.equal(v.rafficaKmh, 27.4);
  assert.equal(v.direzione, 76);
  assert.equal(v.stale, false);
  assert.equal(parseCpsmWind(rows(1039, '70 gradi, -999 m/s, -999 m/s'), now).velocitaKmh, null);
});

test('tre schede specifiche con unità e misure indipendenti', () => {
  const data = parseCpsmData(source, now);
  assert.deepEqual(data.stazioni.map(x => x.nome), ['Palazzo Cavalli', 'San Giorgio', 'Punta Salute']);
  assert.equal(data.stazioni[0].misure.pressione.valore, 1013.7);
  assert.equal(data.stazioni[0].misure.radiazione.valore, 0);
  assert.equal(data.stazioni[2].misure.tempacqua.valore, 12.3);
});

test('misure mancanti, -999 e timestamp vecchi non diventano dati correnti', () => {
  const data = parseCpsmData({
    ...source,
    tempacqua: [{ ID_stazione: '1025' }],
    pressione: rows(1026, '-999 hPa'),
    vento: rows(1039, '76 gradi, 5.5 m/s, 7.6 m/s', '2026-08-08 15:35:00')
  }, now);
  assert.equal(data.stazioni[0].misure.pressione.valore, null);
  assert.equal(data.stazioni[0].misure.pressione.stale, true);
  assert.equal(data.stazioni[1].misure.vento.stale, true);
  assert.equal(data.stazioni[2].misure.tempacqua.valore, null);
});

test('un solo recupero concorrente condiviso e cache quinqueminutale', async () => {
  resetCpsmForTest();
  let calls = 0;
  const fetchFn = async url => {
    calls++;
    const key = Object.keys(source).find(k => url.endsWith(k + '.json'));
    assert.ok(key, url);
    return new Response(JSON.stringify(source[key]), { status: 200 });
  };
  const [a, b] = await Promise.all([
    getCpsmData({ fetchFn, now }),
    getCpsmData({ fetchFn, now })
  ]);
  assert.equal(calls, 6);
  assert.equal(a.stazioni.length, 3);
  assert.equal(b.available, true);
  await getCpsmData({ fetchFn, now: now + 60_000 });
  assert.equal(calls, 6);
  resetCpsmForTest();
});
