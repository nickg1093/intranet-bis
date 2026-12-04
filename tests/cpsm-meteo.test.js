import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCpsmTime, parseCpsmWind, parseCpsmData,
  getCpsmData, resetCpsmForTest } from '../src/services/cpsm-meteo.service.js';

const now = Date.parse('2026-11-21T15:00:00Z');
const instant = '2026-11-21 16:00:00';
const row = (id, value, date = instant) => ({ ID_stazione: String(id), data: date, valore: value });
const source = {
  vento: [
    row(1039, '76 gradi, 5.5 m/s, 7.6 m/s'),
    row(1029, '128 gradi, 2.3 m/s, 4 m/s'),
    row(1047, '22 gradi, 1 m/s, 3 m/s'),
    row(1049, '300 gradi, 0 m/s, 0.5 m/s')
  ],
  pressione: [row(1026, '1013.7 hPa'), row(1039, '1014 hPa')],
  temparia: [row(1026, '8.5 °C'), row(1039, '9.3 °C')],
  umidita: [row(1026, '47 %'), row(1039, '50 %')],
  tempacqua: [row(1025, '12.3 °C')]
};

test('ora solare fissa UTC+1 anche in estate e date impossibili rifiutate', () => {
  assert.equal(parseCpsmTime('2026-11-21 16:00:00'), '2026-11-21T15:00:00.000Z');
  assert.equal(parseCpsmTime('2026-07-21 16:00:00'), '2026-07-21T15:00:00.000Z');
  assert.equal(parseCpsmTime('2026-02-31 11:00:00'), null);
});

test('vento open data: 4 stazioni distinte, San Giorgio solo una volta, valori in km/h', () => {
  const wind = parseCpsmData(source, now).categorie.vento;
  assert.deepEqual(wind.map(x => x.nome), ['San Giorgio', 'Misericordia', 'Marittima', "Sant'Andrea"]);
  assert.equal(wind[0].velocitaKmh, 19.8);
  assert.equal(wind[0].rafficaKmh, 27.4);
  assert.equal(wind[0].direzione, 76);
  assert.equal(wind[3].velocitaKmh, 0);
  assert.equal(wind[3].rafficaKmh, 1.8);
  assert.equal(parseCpsmWind([row(1039, '70 gradi, -999 m/s, -999 m/s')], now).velocitaKmh, null);
});

test('vento: varianti della fonte e nessuna confusione tra media e raffica', () => {
  const variations = [
    '76 gradi, 5.5 m/s, 7.6 m/s',
    '76°, 5.5 m/s, 7.6 m/s',
    '76 gradi, 5,5 m/s, 7,6 m/s',
    '76 gradi, 5.5 m / s, 7.6 m/s'
  ];
  for (const raw of variations) {
    const data = parseCpsmWind([row(1039, raw)], now);
    assert.equal(data.velocitaKmh, 19.8, raw);
    assert.equal(data.rafficaKmh, 27.4, raw);
    assert.equal(data.direzione, 76, raw);
  }
  assert.equal(parseCpsmWind([row(1039, 'non disponibile')], now).velocitaKmh, null);
});

test('CPSM: due letture uguali con orari diversi, conta il timestamp più recente', () => {
  const result = parseCpsmWind([
    row(1039, '76 gradi, 5.5 m/s, 7.6 m/s', '2026-11-21 15:55:00'),
    row(1039, '76 gradi, 5.5 m/s, 7.6 m/s', instant)
  ], now);
  assert.equal(result.velocitaKmh, 19.8);
  assert.equal(result.rafficaKmh, 27.4);
  assert.equal(result.ultimoDato, '2026-11-21T15:00:00.000Z');
  const reordered = parseCpsmWind([
    row(1039, '76 gradi, 5.5 m/s, 7.6 m/s', instant),
    row(1039, '20 gradi, 1 m/s, 2 m/s', '2026-11-21 15:55:00')
  ], now);
  assert.equal(reordered.velocitaKmh, 19.8);
  assert.equal(reordered.ultimoDato, result.ultimoDato);
});

test('CPSM: un timestamp nuovo senza dato non riprende erroneamente la vecchia misura', () => {
  const result = parseCpsmWind([
    row(1039, '76 gradi, 5.5 m/s, 7.6 m/s', '2026-11-21 15:55:00'),
    { ID_stazione: '1039', data: instant }
  ], now);
  assert.equal(result.velocitaKmh, null);
  assert.equal(result.ultimoDato, '2026-11-21T15:00:00.000Z');
});

test('categorie e stazioni: quattro vento, una pressione, una acqua, due umidità, due aria', () => {
  const data = parseCpsmData(source, now).categorie;
  assert.deepEqual(Object.fromEntries(Object.entries(data).map(([key, list]) => [key, list.length])),
    { vento: 4, pressione: 1, tempacqua: 1, umidita: 2, temparia: 2 });
  assert.equal(data.pressione[0].nome, 'Palazzo Cavalli');
  assert.equal(data.pressione[0].valore, 1013.7);
  assert.equal(data.tempacqua[0].nome, 'Punta Salute');
  assert.equal(data.tempacqua[0].valore, 12.3);
  assert.deepEqual(data.umidita.map(x => x.nome), ['Palazzo Cavalli', 'San Giorgio']);
  assert.deepEqual(data.temparia.map(x => x.valore), [8.5, 9.3]);
});

test('dati mancanti, -999 e vecchi sono segnalati senza sostituzioni', () => {
  const data = parseCpsmData({
    ...source,
    tempacqua: [row(1025, '-999 °C')],
    umidita: [row(1026, '47 %')],
    pressione: [row(1026, '-999 hPa')],
    vento: [row(1039, '76 gradi, 5.5 m/s, 7.6 m/s', '2026-08-08 15:35:00')]
  }, now).categorie;
  assert.equal(data.pressione[0].valore, null);
  assert.equal(data.pressione[0].stale, true);
  assert.equal(data.tempacqua[0].valore, null);
  assert.equal(data.umidita[1].valore, null);
  assert.equal(data.vento[0].stale, true);
  assert.equal(data.vento[1].velocitaKmh, null);
});

test('singolo recupero condiviso con cinque endpoint e cache un minuto', async () => {
  resetCpsmForTest();
  let calls = 0;
  const fetchFn = async url => {
    calls++;
    const key = Object.keys(source).find(k => url.endsWith(k + '.json'));
    assert.ok(key, url);
    return new Response(JSON.stringify(source[key]), { status: 200 });
  };
  const [a, b] = await Promise.all([
    getCpsmData({ fetchFn, now }), getCpsmData({ fetchFn, now })
  ]);
  assert.equal(calls, 5);
  assert.equal(a.categorie.vento.length, 4);
  assert.equal(b.available, true);
  await getCpsmData({ fetchFn, now: now + 30_000 });
  assert.equal(calls, 5);
  resetCpsmForTest();
});

