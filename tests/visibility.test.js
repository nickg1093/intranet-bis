import test from 'node:test';
import assert from 'node:assert/strict';
import { getVisibility, parseVisibility, resetVisibilityForTest } from '../src/services/visibility.service.js';

const now = Date.parse('2026-11-21T15:00:00Z');
const station = (name, time, value) => ({
  nome: name, ultimoDato: time, latitudine: 45.4, longitudine: 12.3,
  meterDetails: [{ tipo: 'VISIBILIMETER', visibilita: value }, { tipo: 'ANEMOMETER', velocita: 3 }]
});
const sample = [
  station('A', '2026-11-21T15:00:00Z', 200),
  station('B', '2026-11-21T14:00:00Z', 800)
];
const jwt = () => ['eyJhbGciOiJIUzI1NiJ9',
  Buffer.from(JSON.stringify({ exp: Math.floor(now / 1000) + 900 })).toString('base64url'),
  'test-signature'].join('.');

test('filtra visibilimetri e segnala misure vecchie, senza confonderle con dati attuali', () => {
  const result = parseVisibility(sample, now);
  assert.deepEqual(result.map(x => x.nome), ['A', 'B']);
  assert.equal(result[0].visibilita, 200);
  assert.equal(result[0].stale, false);
  assert.equal(result[1].stale, true);
  assert.throws(() => parseVisibility({ foo: 1 }), /Formato/);
});

test('fonte disabilitata: nessun accesso remoto', async () => {
  resetVisibilityForTest();
  let calls = 0;
  const result = await getVisibility({ enabled: false, fetchFn: () => { calls++; } });
  assert.equal(result.enabled, false);
  assert.equal(calls, 0);
});

test('autenticazione JWT, una sola lettura condivisa e cache', async () => {
  resetVisibilityForTest();
  let count = 0;
  const fetchFn = async (url, opts) => {
    count++;
    if (url.endsWith('/auth')) {
      assert.equal(JSON.parse(opts.body).password, null);
      return new Response(null, { status: 200, headers: { Authorization: jwt() } });
    }
    assert.equal(opts.headers.Authorization, 'Bearer ' + jwt());
    return new Response(JSON.stringify(sample), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const [first, second] = await Promise.all([
    getVisibility({ enabled: true, fetchFn, now }),
    getVisibility({ enabled: true, fetchFn, now })
  ]);
  assert.equal(first.stazioni.length, 2);
  assert.equal(second.stazioni.length, 2);
  assert.equal(count, 2);
  await getVisibility({ enabled: true, fetchFn, now: now + 60_000 });
  assert.equal(count, 2);
  resetVisibilityForTest();
});
