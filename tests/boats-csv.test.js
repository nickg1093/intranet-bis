import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBoatsCsv, syncBoatsFromCsv } from '../src/services/boats-csv.js';
import Database from 'better-sqlite3';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

test('un riavvio con CSV invariato non scrive di nuovo nel database', async () => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'boats-csv-'));
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE boats (id INTEGER PRIMARY KEY, nome TEXT UNIQUE, targa TEXT, portata_passeggeri INTEGER, soglia_tronchetto REAL, soglia_scomenzera REAL)');
    const file = path.join(folder, 'boats.csv');
    writeFileSync(file, 'nome;portata_passeggeri\nALILAGUNA 1;100\n');
    await syncBoatsFromCsv(db, file);
    const before = db.prepare('SELECT total_changes() AS n').get().n;
    await syncBoatsFromCsv(db, file);
    assert.equal(db.prepare('SELECT total_changes() AS n').get().n, before);
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
