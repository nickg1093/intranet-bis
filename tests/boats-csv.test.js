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

test('accetta nome e portata senza inventare targa o soglie', () => {
  const boats = parseBoatsCsv('nome;portata_passeggeri\nALILAGUNA 1;100\nAFRICA;37\n');
  assert.equal(boats.length, 2);
  assert.equal(boats[0].targa, null);
  assert.equal(boats[0].soglia_tronchetto, null);
  assert.equal(boats[1].portata_passeggeri, 37);
});

test('ignora le righe commentate e rifiuta portate incomplete', () => {
  const csv = 'nome;targa;portata_passeggeri;soglia_tronchetto_cm;soglia_scomenzera_cm\n# esempio;XX;1;1;1\n';
  assert.deepEqual(parseBoatsCsv(csv), []);
  assert.throws(() => parseBoatsCsv(`${csv}Barca;VE-02;;90;`), /portata_passeggeri/);
});
