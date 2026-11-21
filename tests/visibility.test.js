import test from 'node:test';
import assert from 'node:assert/strict';
import { getVisibility, parseVisibility, parseWind, resetVisibilityForTest } from '../src/services/visibility.service.js';

const now = Date.parse('2026-11-21T15:00:00Z');
const validTime = '2026-11-21T15:00:00Z';
const oldTime = '2026-11-21T14:00:00Z';
const row = (nome, tipo, sensor, ultimoDato = validTime) => ({
  nome, ultimoDato, latitudine: 45.4, longitudine: 12.3,
  meterDetails: [{ tipo, ...sensor }]
});
const sample = [
  row('SPIGNON', 'VISIBILIMETER', { visibilita: 500 }),
  row('SAN SERVOLO', 'VISIBILIMETER', { visibilita: 1200 }),
  row('MARITTIMA', 'VISIBILIMETER', { visibilita: 400 }, oldTime),
  row("SANT'ANDREA", 'VISIBILIMETER', { visibilita: 200 }),
  row('SAN GIORGIO ISOLA', 'ANEMOMETER', { velocita: 0, direzione: 348, raffica: 0 }),
  row("SANT'ANDREA", 'ANEMOMETER', { velocita: 2.33, direzione: 1, raffica: 2.5 }),
  row('SAN SERVOLO', 'ANEMOMETER', { velocita: 1.16, direzione: 33 }),
  row('MARITTIMA', 'ANEMOMETER', { velocita: 1.16, direzione: 293, raffica: 2.13 }, oldTime),
  row('FUSINA', 'ANEMOMETER', { velocita: 3.2, direzione: 100 })
];
const jwt = () => ['eyJhbGciOiJIUzI1NiJ9',
  Buffer.from(JSON.stringify({ exp: Math.floor(now / 1000) + 900 })).toString('base64url'),
  'test-signature'].join('.');

test('visibilità: soltanto le tre stazioni richieste, ordinate e con dati vecchi distinti', () => {
  const result = parseVisibility(sample, now);
  assert.deepEqual(result.map(x => x.nome), ['San Servolo', 'Marittima', "Sant'Andrea"]);
  assert.deepEqual(result.map(x => x.visibilita), [1200, 400, 200]);
  assert.equal(result[0].stale, false);
  assert.equal(result[1].stale, true);
  assert.equal(result[2].stale, false);
  assert.throws(() => parseVisibility({}), /Formato/);
});

test('anemometri: quattro stazioni richieste, direzione, raffiche opzionali e zero valido', () => {
  const result = parseWind(sample, now);
  assert.deepEqual(result.map(x => x.nome), ['San Giorgio', "Sant'Andrea", 'San Servolo', 'Marittima']);
  assert.equal(result[0].velocitaKmh, 0);
  assert.equal(result[0].rafficaKmh, 0);
  assert.equal(result[0].direzione, 348);
  assert.equal(result[1].velocitaKmh, 8.4); // 2,33 m/s × 3,6
  assert.equal(result[1].rafficaKmh, 9); // 2,5 m/s × 3,6
  assert.equal(result[2].velocitaKmh, 4.2); // 1,16 m/s × 3,6
  assert.equal(result[2].rafficaKmh, null);
  assert.equal(result[3].stale, true);
  assert.throws(() => parseWind('x'), /Formato/);
});

test('sensori mancanti restituiscono dato non disponibile, mai 0 inventati', () => {
  const visibility = parseVisibility([], now);
  const wind = parseWind([], now);
  assert.equal(visibility.length, 3);
  assert.equal(wind.length, 4);
  assert.ok(visibility.every(x => x.visibilita === null && x.stale));
  assert.ok(wind.every(x => x.velocitaKmh === null && x.rafficaKmh === null && x.stale));
});

test('fonte disabilitata: non interroga vePORTO', async () => {
  resetVisibilityForTest();
  let calls = 0;
  const result = await getVisibility({ enabled: false, fetchFn: () => { calls++; } });
  assert.equal(result.enabled, false);
  assert.deepEqual(result.anemometri, []);
  assert.equal(calls, 0);
});

test('autenticazione JWT, singola lettura condivisa e cache per vento e visibilità', async () => {
  resetVisibilityForTest();
  let count = 0;
  const fetchFn = async (url, options) => {
    count++;
    if (url.endsWith('/auth')) {
      assert.equal(JSON.parse(options.body).password, null);
      return new Response(null, { status: 200, headers: { Authorization: jwt() } });
    }
    assert.equal(options.headers.Authorization, 'Bearer ' + jwt());
    return new Response(JSON.stringify(sample), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const [first, second] = await Promise.all([
    getVisibility({ enabled: true, fetchFn, now }),
    getVisibility({ enabled: true, fetchFn, now })
  ]);
  assert.equal(first.stazioni.length, 3);
  assert.equal(first.anemometri.length, 4);
  assert.equal(second.anemometri.length, 4);
  assert.equal(count, 2);
  await getVisibility({ enabled: true, fetchFn, now: now + 60_000 });
  assert.equal(count, 2);
  resetVisibilityForTest();
});
