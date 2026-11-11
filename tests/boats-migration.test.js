import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

test('migra lo schema vecchio conservando ID e riferimenti delle segnalazioni', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'intranet-migration-'));
  try {
    const file = path.join(directory, 'legacy.sqlite');
    const legacy = new Database(file);
    legacy.exec(`
      CREATE TABLE boats (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL UNIQUE, targa TEXT NOT NULL UNIQUE, portata_passeggeri INTEGER NOT NULL, soglia_tronchetto REAL NOT NULL, soglia_scomenzera REAL NOT NULL);
      CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, matricola TEXT UNIQUE, nome TEXT, cognome TEXT, email TEXT, password_hash TEXT);
      CREATE TABLE reports (id INTEGER PRIMARY KEY AUTOINCREMENT, boat_id INTEGER REFERENCES boats(id), user_id INTEGER REFERENCES users(id), created_at TEXT);
      INSERT INTO boats VALUES (7, 'Barca prova', 'VE-07', 40, 80, 75);
      INSERT INTO users VALUES (2, '2', 'Mario', 'Rossi', 'test@example.com', 'hash');
      INSERT INTO reports VALUES (3, 7, 2, '2026-11-10');
    `);
    legacy.close();

    const script = `import db from './src/config/database.js';
      const cols = db.prepare('PRAGMA table_info(boats)').all();
      const nullable = cols.filter(x => ['targa','soglia_tronchetto','soglia_scomenzera','soglia_guglie','equipaggio'].includes(x.name)).every(x => x.notnull === 0);
      const added = ['equipaggio','soglia_guglie'].every(name => cols.some(x => x.name === name));
      const boat = db.prepare('SELECT id,nome FROM boats WHERE id=7').get();
      const report = db.prepare('SELECT boat_id FROM reports WHERE id=3').get();
      const foreignKeys = db.pragma('foreign_key_check');
      console.log(JSON.stringify({nullable,added,boat,report,foreignKeys})); db.close();`;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: { ...process.env, NODE_ENV: 'test', DB_PATH: file, GITHUB_TOKEN: '', DATA_ENCRYPTION_KEY: '', GITHUB_DATA_REPO: '' },
      encoding: 'utf8'
    });
    assert.equal(child.status, 0, child.stderr);
    const result = JSON.parse(child.stdout.trim());
    assert.equal(result.nullable, true);
    assert.equal(result.added, true);
    assert.deepEqual(result.boat, { id: 7, nome: 'Barca prova' });
    assert.deepEqual(result.report, { boat_id: 7 });
    assert.deepEqual(result.foreignKeys, []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
