import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBoatsCsv } from '../src/services/boats-csv.js';

test('legge campi e soglie con separatore standard punto e virgola', () => {
  const boats = parseBoatsCsv([
    'nome;targa;portata_passeggeri;soglia_tronchetto_cm;soglia_scomenzera_cm',
    '"Barca ""Uno""";VE-01;54;80;72,5'
  ].join('\n'));
  assert.equal(boats.length, 1);
  assert.equal(boats[0].nome, 'Barca "Uno"');
  assert.equal(boats[0].portata_passeggeri, 54);
  assert.equal(boats[0].soglia_scomenzera, 72.5);
});

test('ignora le righe commentate e rifiuta righe incomplete', () => {
  const csv = 'nome;targa;portata_passeggeri;soglia_tronchetto_cm;soglia_scomenzera_cm\n# esempio;XX;1;1;1\n';
  assert.deepEqual(parseBoatsCsv(csv), []);
  assert.throws(() => parseBoatsCsv(`${csv}Barca;VE-02;45;90;`), /soglie/);
});
