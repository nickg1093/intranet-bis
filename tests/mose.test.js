import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMose, refreshMose, resetMoseForTest, snapshotMose } from '../src/services/mose.service.js';

const row = (mouth, barrier, state) => `<tr><td>${mouth}</td><td>${barrier}</td><td>${state}</td></tr>`;
const page = states => `<table><thead><tr><th>BOCCHE DI PORTO</th><th>BARRIERE</th><th>STATO</th></tr></thead><tbody>
  ${row('Bocca di Lido', 'Barriera di Treporti', states[0])}
  ${row('Bocca di Lido', 'Barriera di San Nicolò', states[1])}
  ${row('Bocca di Malamocco', 'Barriera di Malamocco', states[2])}
  ${row('Bocca di Chioggia', 'Barriera di Chioggia', states[3])}
  </tbody></table>`;

test('MOSE: quattro barriere e priorità dello stato, senza inventare dati', () => {
  const resting = 'Paratoie in recesso';
  assert.equal(parseMose(page([resting, resting, resting, resting])).titolo,
    'MOSE non attivo: paratoie in recesso');
  const active = parseMose(page(['Barriera sollevata', resting, 'Barriera in fase di sollevamento', resting]));
  assert.equal(active.stato, 'sollevata');
  assert.equal(active.colore, 'rosso');
  assert.equal(active.barriere.length, 4);
  assert.match(active.titolo, /1 barriera sollevata su 4/);
  assert.equal(parseMose('<html><body>Pagina temporaneamente indisponibile</body></html>'), null);
  assert.equal(parseMose(page([resting, resting, resting, resting]).replace(/<tr><td>Bocca di Chioggia[\s\S]*?<\/tr>/, '')), null);
});

test('MOSE: una sola lettura per molti utenti e stato vecchio segnalato', async () => {
  resetMoseForTest();
  const now = Date.now();
  let calls = 0;
  const fetchFn = async () => { calls++; return new Response(page(Array(4).fill('Paratoie in recesso')), { status: 200 }); };
  const [a, b] = await Promise.all([refreshMose({ fetchFn, now }), refreshMose({ fetchFn, now })]);
  assert.equal(calls, 1);
  assert.equal(a.available, true);
  assert.equal(b.barriere.length, 4);
  await refreshMose({ fetchFn, now: now + 60_000 });
  assert.equal(calls, 1);
  assert.equal(snapshotMose(now + 46 * 60_000).stale, true);
  resetMoseForTest();
});
