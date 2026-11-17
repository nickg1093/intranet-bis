import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMose, refreshMose, resetMoseForTest, snapshotMose } from '../src/services/mose.service.js';
import { moseEventTime } from '../public/js/mose-event.js';
import { placeExtremeLabels } from '../public/js/tide-chart.js';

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

test('l’orario pubblicato dall’Autorità usa il fuso di Venezia e AM/PM', () => {
  assert.equal(moseEventTime({ data: '18/11/2026', orario: '04:00 AM' }), Date.UTC(2026, 10, 18, 3));
  assert.equal(moseEventTime({ data: '18/07/2026', orario: '04:00 AM' }), Date.UTC(2026, 6, 18, 2));
  assert.equal(moseEventTime({ data: '18/11/2026', orario: '12:00 AM' }), Date.UTC(2026, 10, 17, 23));
  assert.equal(moseEventTime({ data: '31/02/2026', orario: '04:00 AM' }), null);
});

test('il grafico evita etichette sovrapposte alla linea MOSE e fra estremi vicini', () => {
  const time = new Date('2026-11-18T03:00:00Z').toISOString();
  const labels = placeExtremeLabels([
    { time, valore: 110, tipo: 'max' },
    { time, valore: 111, tipo: 'max' }
  ], { X: () => 150, Y: value => 180 - value, left: 40, right: 260,
    top: 35, bottom: 220, eventX: 150, thresholdYs: [70] });
  assert.ok(labels.some(Boolean));
  for (const label of labels.filter(Boolean)) {
    assert.ok(Math.abs(label.x - 150) > 20);
    assert.ok(label.y + 4 < 70 || label.y - 13 > 70);
  }
  if (labels[0] && labels[1]) assert.notDeepEqual([labels[0].x, labels[0].y], [labels[1].x, labels[1].y]);
});
