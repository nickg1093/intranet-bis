// Prova di ripristino isolata: non apre né modifica il database dell'app.
import 'dotenv/config';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createGitHubStore, decodeArchive } from '../src/services/github-store.js';

const archivePath = process.argv[2];
const scratch = await mkdtemp(path.join(os.tmpdir(), 'bis-backup-check-'));
let database;
try {
  const archive = archivePath
    ? await readFile(path.resolve(archivePath))
    : await createGitHubStore().getEncryptedArchive();
  if (!archive) throw new Error('Archivio cifrato non trovato.');
  const dbPath = path.join(scratch, 'restore.db');
  await writeFile(dbPath, decodeArchive(archive), { mode: 0o600 });
  database = new Database(dbPath, { readonly: true, fileMustExist: true });
  const result = database.pragma('integrity_check');
  if (result.length !== 1 || result[0].integrity_check !== 'ok') throw new Error('Controllo integrità SQLite fallito.');
  const required = ['users', 'boats', 'reports', 'personal_shifts'];
  const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name));
  if (required.some(name => !tables.has(name))) throw new Error('Archivio incompleto: mancano tabelle essenziali.');
  console.log(`Ripristino di prova riuscito: integrità SQLite OK, ${archive.length} byte cifrati.`);
} finally {
  database?.close();
  await rm(scratch, { recursive: true, force: true });
}
