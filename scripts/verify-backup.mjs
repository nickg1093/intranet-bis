// Prova di ripristino isolata: non apre né modifica il database dell'app.
import 'dotenv/config';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createGitHubStore, decodeArchive } from '../src/services/github-store.js';
import { swapSchemaObjects } from '../src/config/shift-swaps-schema.js';

const args=process.argv.slice(2),strictCambio=args.includes('--require-cambi'),strictContinuity=args.includes('--require-continuity');
const paths=args.filter(x=>x!=='--require-cambi'&&x!=='--require-continuity');
if(paths.length>1||paths.some(x=>x.startsWith('--')))throw new Error('Uso: npm run backup:verify -- [file.enc] [--require-cambi] [--require-continuity]');
const archivePath=paths[0];
const scratch = await mkdtemp(path.join(process.env.ALI_BACKUP_CHECK_ROOT||os.tmpdir(), 'bis-backup-check-'));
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
  const foreign=database.pragma('foreign_key_check');
  if(foreign.length)throw new Error('Controllo integrità relazionale SQLite fallito.');
  if(strictCambio){
    const objects=new Set(database.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','index')").all().map(row=>row.name));
    if(swapSchemaObjects.some(name=>!objects.has(name)))throw new Error('Archivio precedente o incompleto: schema Cambi richiesto non presente integralmente.');
  }
  if(strictContinuity&&['assisted_otp_requests','assisted_otp_audit','registration_attempts','app_settings'].some(name=>!tables.has(name)))throw new Error('Archivio precedente o incompleto: schema continuità non presente.');
  console.log(`Ripristino di prova riuscito: integrità SQLite e chiavi esterne OK${strictCambio?', schema Cambi completo':''}, ${archive.length} byte cifrati.`);
} finally {
  database?.close();
  await rm(scratch, { recursive: true, force: true });
}
