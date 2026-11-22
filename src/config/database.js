/**
 * SQLite locale come cache transazionale dell'applicazione.
 * In produzione il database viene ripristinato e cifrato su GitHub prima che
 * il server accetti richieste; il file di lavoro resta sul filesystem effimero.
 */
import 'dotenv/config';
import Database from 'better-sqlite3';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGitHubStore, isGitHubStoreConfigured } from '../services/github-store.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(moduleDir, '../../..');
const dataDir = process.env.DATA_DIR
  || (process.env.NODE_ENV === 'production' ? path.join(os.tmpdir(), 'intranet-bis') : path.join(projectDir, 'data'));
const databasePath = process.env.DB_PATH || path.join(dataDir, 'app.db');

// Modalità staging intenzionalmente scollegata da qualunque archivio remoto.
// Non può usare il token o la chiave GitHub di produzione, neppure per errore.
const STAGING_EPHEMERAL = process.env.INTRANET_STAGING_EPHEMERAL === 'true';
if (STAGING_EPHEMERAL && (process.env.GITHUB_TOKEN || process.env.GITHUB_DATA_REPO ||
    process.env.DATA_ENCRYPTION_KEY || process.env.DB_PATH || process.env.DATA_DIR)) {
  throw new Error('Staging isolato: rimuovere ogni configurazione di archivio esterno o percorso database.');
}
if (process.env.NODE_ENV === 'production' && !STAGING_EPHEMERAL && !isGitHubStoreConfigured()) {
  throw new Error('Archivio non configurato: servono GITHUB_TOKEN, DATA_ENCRYPTION_KEY e GITHUB_DATA_REPO.');
}

const store = !STAGING_EPHEMERAL && isGitHubStoreConfigured() ? createGitHubStore() : null;
await mkdir(path.dirname(databasePath), { recursive: true });
if (store) await store.restore(databasePath);

const nativeDb = new Database(databasePath);
nativeDb.pragma('journal_mode = WAL');
nativeDb.pragma('foreign_keys = ON');
const requiredSchemaObjects = new Set([
  'users', 'otps', 'boats', 'reports', 'report_updates', 'boat_favorites', 'user_notifications', 'tide_observations', 'meteo_observations', 'app_settings',
  'machine_boats',
  'idx_reports_boat_created', 'idx_updates_report_created', 'idx_notifications_user_created'
]);
const existingSchemaObjects = new Set(
  nativeDb.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index')").all().map(row => row.name)
);
const schemaNeedsMigration = [...requiredSchemaObjects].some(name => !existingSchemaObjects.has(name));
nativeDb.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    matricola TEXT UNIQUE NOT NULL,
    nome TEXT NOT NULL,
    cognome TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    verified INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    role TEXT NOT NULL DEFAULT 'member',
    professional_role TEXT NOT NULL DEFAULT 'sailor',
    group_name TEXT NOT NULL DEFAULT 'Generale',
    active INTEGER NOT NULL DEFAULT 1
    ,approved_at TEXT
    ,approved_by INTEGER
    ,privacy_ack_at TEXT
    ,sensitive_consent_at TEXT
  );
  CREATE TABLE IF NOT EXISTS otps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL,
    code TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT,
    expires_at DATETIME NOT NULL
  );
  CREATE TABLE IF NOT EXISTS boats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL UNIQUE,
    targa TEXT UNIQUE,
    portata_passeggeri INTEGER NOT NULL,
    equipaggio INTEGER,
    soglia_tronchetto REAL,
    soglia_scomenzera REAL,
    soglia_guglie REAL
  );
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    boat_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    ambitos TEXT NOT NULL,
    descrizione_std TEXT NOT NULL,
    dettaglio TEXT,
    stato TEXT DEFAULT 'APERT',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(boat_id) REFERENCES boats(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS report_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    azione TEXT NOT NULL,
    commento TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(report_id) REFERENCES reports(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS boat_favorites (
    user_id INTEGER NOT NULL,
    boat_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(user_id, boat_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(boat_id) REFERENCES boats(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS user_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    report_id INTEGER,
    event_type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    read_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(report_id) REFERENCES reports(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tide_observations (
    observed_at TEXT PRIMARY KEY,
    value_cm REAL NOT NULL
  );
  -- Unica tabella di storico meteo: vePORTO, CPSM e METAR.
  CREATE TABLE IF NOT EXISTS meteo_observations (
    source TEXT NOT NULL CHECK (source IN ('veporto','cpsm','metar')),
    metric TEXT NOT NULL,
    station TEXT NOT NULL,
    observed_at TEXT NOT NULL,
    value REAL NOT NULL,
    gust REAL,
    direction REAL,
    qualifier TEXT NOT NULL DEFAULT 'exact' CHECK (qualifier IN ('exact','lower','upper')),
    code TEXT,
    PRIMARY KEY (source, metric, station, observed_at)
  );
  CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS personal_shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shift_date TEXT NOT NULL,
    code TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'work',
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    paid_minutes INTEGER NOT NULL,
    break_start TEXT,
    break_end TEXT,
    note TEXT NOT NULL DEFAULT '',
    extras_json TEXT NOT NULL DEFAULT '{}',
    series_id TEXT,
    color TEXT NOT NULL DEFAULT 'blue',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((break_start IS NULL) = (break_end IS NULL))
  );
  CREATE TABLE IF NOT EXISTS machine_boats (
    service_date TEXT NOT NULL,
    machine_code TEXT NOT NULL,
    boat_id INTEGER NOT NULL REFERENCES boats(id) ON DELETE RESTRICT,
    updated_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(service_date, machine_code)
  );
  CREATE TABLE IF NOT EXISTS boat_chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    boat_id INTEGER NOT NULL REFERENCES boats(id) ON DELETE RESTRICT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    edited_at TEXT,
    deleted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_boat_chat_boat_time ON boat_chat_messages(boat_id, created_at DESC, id DESC);
  CREATE TABLE IF NOT EXISTS shift_recurrence_rules (
    series_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    start_date TEXT NOT NULL,
    interval_days INTEGER NOT NULL CHECK(interval_days BETWEEN 1 AND 366),
    until_date TEXT,
    template_json TEXT NOT NULL,
    follow_catalog INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS shift_recurrence_exceptions (
    series_id TEXT NOT NULL REFERENCES shift_recurrence_rules(series_id) ON DELETE CASCADE,
    shift_date TEXT NOT NULL,
    PRIMARY KEY(series_id, shift_date)
  );
  CREATE INDEX IF NOT EXISTS idx_machine_boats_date ON machine_boats(service_date);
  CREATE INDEX IF NOT EXISTS idx_personal_shifts_user_date ON personal_shifts(user_id, shift_date, id);
  CREATE INDEX IF NOT EXISTS idx_tide_observations_time ON tide_observations(observed_at);
  CREATE INDEX IF NOT EXISTS idx_meteo_observations_time ON meteo_observations(observed_at);
  CREATE INDEX IF NOT EXISTS idx_reports_boat_created ON reports(boat_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_updates_report_created ON report_updates(report_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON user_notifications(user_id, created_at DESC);
`);

// Migrazione atomica, non distruttiva e ripetibile dello storico meteomarino.
// Conserva tutte le righe esistenti e importa l'eventuale archivio METAR legacy
// in un'unica tabella. Non cancella la tabella METAR precedente (backup).
const meteoColumns = new Set(nativeDb.prepare('PRAGMA table_info(meteo_observations)')
  .all().map(column => column.name));
const meteoTableSql = nativeDb.prepare(
  "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'meteo_observations'"
).get()?.sql || '';
const needsMeteoRebuild = !meteoColumns.has('qualifier') ||
  !meteoColumns.has('code') || !meteoTableSql.includes("'metar'");
const legacyMetarExists = nativeDb.prepare(
  "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'metar_visibility_observations'"
).get() !== undefined;
let meteoMigrated = false;
let metarRowsImported = false;
if (needsMeteoRebuild || legacyMetarExists) {
  nativeDb.transaction(() => {
    if (needsMeteoRebuild) {
      nativeDb.exec(`
        CREATE TABLE meteo_observations_next (
          source TEXT NOT NULL CHECK (source IN ('veporto','cpsm','metar')),
          metric TEXT NOT NULL,
          station TEXT NOT NULL,
          observed_at TEXT NOT NULL,
          value REAL NOT NULL,
          gust REAL,
          direction REAL,
          qualifier TEXT NOT NULL DEFAULT 'exact' CHECK (qualifier IN ('exact','lower','upper')),
          code TEXT,
          PRIMARY KEY (source, metric, station, observed_at)
        );
      `);
      nativeDb.exec(`INSERT OR IGNORE INTO meteo_observations_next
        (source, metric, station, observed_at, value, gust, direction)
        SELECT source, metric, station, observed_at, value, gust, direction
        FROM meteo_observations`);
      nativeDb.exec('DROP TABLE meteo_observations');
      nativeDb.exec('ALTER TABLE meteo_observations_next RENAME TO meteo_observations');
      nativeDb.exec('CREATE INDEX idx_meteo_observations_time ON meteo_observations(observed_at)');
      meteoMigrated = true;
    }
    if (legacyMetarExists) {
      const copied = nativeDb.prepare(`INSERT OR IGNORE INTO meteo_observations
        (source, metric, station, observed_at, value, qualifier, code)
        SELECT 'metar', 'visibilita', station, observed_at, value_m, qualifier, code
        FROM metar_visibility_observations`).run();
      metarRowsImported = copied.changes > 0;
    }
  })();
}

const userColumns = new Set(nativeDb.prepare('PRAGMA table_info(users)').all().map(column => column.name));
let userSchemaNeedsMigration = false;
for (const [name, definition] of [
  ['verified', 'INTEGER NOT NULL DEFAULT 0'],
  ['role', "TEXT NOT NULL DEFAULT 'member'"],
  ['professional_role', "TEXT NOT NULL DEFAULT 'captain'"],
  ['group_name', "TEXT NOT NULL DEFAULT 'Generale'"],
  ['active', 'INTEGER NOT NULL DEFAULT 1']
  ,['approved_at', 'TEXT']
  ,['approved_by', 'INTEGER']
  ,['privacy_ack_at', 'TEXT']
  ,['sensitive_consent_at', 'TEXT']
]) {
  if (!userColumns.has(name)) {
    nativeDb.exec(`ALTER TABLE users ADD COLUMN ${name} ${definition}`);
    userSchemaNeedsMigration = true;
  }
}

// Gli account già verificati prima di questa versione conservano l'accesso.
// Nuove registrazioni e registrazioni dopo reset restano invece in attesa.
if (!nativeDb.prepare("SELECT 1 FROM app_settings WHERE key = 'approval_migration_v1'").get()) {
  nativeDb.prepare("UPDATE users SET approved_at = COALESCE(approved_at, CURRENT_TIMESTAMP) WHERE verified = 1 AND active = 1").run();
  nativeDb.prepare("INSERT INTO app_settings (key, value) VALUES ('approval_migration_v1', '1')").run();
  userSchemaNeedsMigration = true;
}

// I vecchi account avevano un unico campo ruolo. Conserva i permessi degli
// utenti già registrati e normalizza eventuali ruoli Marinaio precedenti.
if (nativeDb.prepare("SELECT 1 FROM users WHERE role = 'sailor' LIMIT 1").get()) {
  nativeDb.prepare("UPDATE users SET role = 'member', professional_role = 'sailor' WHERE role = 'sailor'").run();
  userSchemaNeedsMigration = true;
}

// Promozione iniziale: solo per un account già verificato. Il marcatore
// persistente impedisce che una nuova registrazione futura erediti i poteri.
let adminBootstrapped = false;
if (!nativeDb.prepare("SELECT 1 FROM app_settings WHERE key = 'admin_bootstrap_v1'").get()) {
  const candidate = nativeDb.prepare('SELECT id FROM users WHERE matricola = ? AND verified = 1 AND active = 1').get(process.env.ADMIN_BOOTSTRAP_MATRICOLA || '745');
  if (candidate) {
    nativeDb.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(candidate.id);
    nativeDb.prepare("INSERT INTO app_settings (key, value) VALUES ('admin_bootstrap_v1', ?)").run(String(candidate.id));
    adminBootstrapped = true;
  }
}

// Ricostruisce il vecchio schema con colonne obbligatorie troppo rigide,
// conservando gli ID a cui fanno riferimento segnalazioni e preferiti.
const boatColumns = nativeDb.prepare('PRAGMA table_info(boats)').all();
const boatSchemaNeedsMigration = boatColumns.some(column =>
  ['targa', 'soglia_tronchetto', 'soglia_scomenzera'].includes(column.name) && column.notnull === 1
);
if (boatSchemaNeedsMigration) {
  nativeDb.pragma('foreign_keys = OFF');
  try {
    nativeDb.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE boats_next (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL UNIQUE,
        targa TEXT UNIQUE,
        portata_passeggeri INTEGER NOT NULL,
        soglia_tronchetto REAL,
        soglia_scomenzera REAL
      );
      INSERT INTO boats_next SELECT id, nome, targa, portata_passeggeri, soglia_tronchetto, soglia_scomenzera FROM boats;
      DROP TABLE boats;
      ALTER TABLE boats_next RENAME TO boats;
      COMMIT;
    `);
    if (nativeDb.pragma('foreign_key_check').length) throw new Error('Relazioni imbarcazioni non valide dopo migrazione');
  } catch (error) {
    if (nativeDb.inTransaction) nativeDb.exec('ROLLBACK');
    throw error;
  } finally {
    nativeDb.pragma('foreign_keys = ON');
  }
}

const currentBoatColumns = new Set(nativeDb.prepare('PRAGMA table_info(boats)').all().map(column => column.name));
let boatFieldsAdded = false;
for (const [name, type] of [['equipaggio', 'INTEGER'], ['soglia_guglie', 'REAL']]) {
  if (!currentBoatColumns.has(name)) {
    nativeDb.exec(`ALTER TABLE boats ADD COLUMN ${name} ${type}`);
    boatFieldsAdded = true;
  }
}

const shiftColumns = new Set(nativeDb.prepare('PRAGMA table_info(personal_shifts)').all().map(column => column.name));
const shiftKindAdded = !shiftColumns.has('kind');
if (shiftKindAdded) nativeDb.exec("ALTER TABLE personal_shifts ADD COLUMN kind TEXT NOT NULL DEFAULT 'work'");
const shiftExtrasAdded = !shiftColumns.has('extras_json');
if (shiftExtrasAdded) nativeDb.exec("ALTER TABLE personal_shifts ADD COLUMN extras_json TEXT NOT NULL DEFAULT '{}'");
const shiftColorAdded = !shiftColumns.has('color');
const chatColumns = new Set(nativeDb.prepare('PRAGMA table_info(boat_chat_messages)').all().map(column => column.name));
const chatRepliesAdded = !chatColumns.has('reply_to');
if (chatRepliesAdded) nativeDb.exec('ALTER TABLE boat_chat_messages ADD COLUMN reply_to INTEGER REFERENCES boat_chat_messages(id) ON DELETE SET NULL');
if (shiftColorAdded) nativeDb.exec("ALTER TABLE personal_shifts ADD COLUMN color TEXT NOT NULL DEFAULT 'blue'");
let chatImported = false;
if (!nativeDb.prepare("SELECT 1 FROM app_settings WHERE key = 'chat_import_v1'").get()) {
  nativeDb.transaction(() => {
    const reportFields = new Set(nativeDb.prepare('PRAGMA table_info(reports)').all().map(column => column.name));
    const updateFields = new Set(nativeDb.prepare('PRAGMA table_info(report_updates)').all().map(column => column.name));
    if (['boat_id', 'user_id', 'code', 'ambitos', 'descrizione_std', 'dettaglio', 'created_at'].every(field => reportFields.has(field))) {
      nativeDb.prepare(`INSERT INTO boat_chat_messages (boat_id, user_id, body, created_at)
        SELECT boat_id, user_id, 'Segnalazione storica ' || code || ': ' || ambitos || ' — ' || descrizione_std ||
          CASE WHEN TRIM(COALESCE(dettaglio, '')) = '' THEN '' ELSE '. ' || dettaglio END,
          created_at FROM reports ORDER BY id`).run();
      if (['report_id', 'user_id', 'azione', 'commento', 'created_at'].every(field => updateFields.has(field)))
        nativeDb.prepare(`INSERT INTO boat_chat_messages (boat_id, user_id, body, created_at)
          SELECT r.boat_id, ru.user_id, 'Aggiornamento ' || r.code || ': ' || ru.azione ||
          CASE WHEN TRIM(COALESCE(ru.commento, '')) = '' THEN '' ELSE '. ' || ru.commento END,
          ru.created_at FROM report_updates ru JOIN reports r ON r.id = ru.report_id ORDER BY ru.id`).run();
    }
    nativeDb.prepare("INSERT INTO app_settings (key, value) VALUES ('chat_import_v1', '1')").run();
  })();
  chatImported = true;
}
// Utente di prova isolato, disponibile soltanto nel database effimero staging.
// Le credenziali non sono inserite nel codice e non vengono mai inviate a GitHub.
if (STAGING_EPHEMERAL) {
  const password = process.env.STAGING_TEST_PASSWORD || '';
  if (password.length < 20) throw new Error('STAGING_TEST_PASSWORD deve contenere almeno 20 caratteri');
  const bcrypt = (await import('bcryptjs')).default;
  const passwordHash = await bcrypt.hash(password, 10);
  nativeDb.prepare(`INSERT INTO users
    (matricola, nome, cognome, email, password_hash, verified, active, approved_at,
     privacy_ack_at, role, professional_role, group_name)
    VALUES (?, ?, ?, ?, ?, 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?, ?, ?)
    ON CONFLICT(matricola) DO UPDATE SET password_hash = excluded.password_hash`)
    .run('VEPORTO-TEST', 'Utente', 'Prova', 'veporto-staging@example.invalid',
      passwordHash, 'member', 'captain', 'Test');
}

let dirtyVersion = schemaNeedsMigration || boatSchemaNeedsMigration || boatFieldsAdded || userSchemaNeedsMigration || adminBootstrapped ||
  !existingSchemaObjects.has('meteo_observations') || meteoMigrated || metarRowsImported || !existingSchemaObjects.has('personal_shifts') || shiftKindAdded || shiftExtrasAdded || shiftColorAdded || chatRepliesAdded || !existingSchemaObjects.has('boat_chat_messages') || !existingSchemaObjects.has('shift_recurrence_rules') || chatImported ? 1 : 0;
let persistedVersion = 0;
const persistedRef = { current: persistedVersion };
const trackedDb = new Proxy(nativeDb, {
  get(target, property) {
    if (property === 'prepare') {
      return (sql, options) => {
        const statement = target.prepare(sql, options);
        return new Proxy(statement, {
          get(inner, key) {
            if (key === 'run') {
              return (...args) => {
                const result = inner.run(...args);
                if (result.changes > 0) dirtyVersion++;
                return result;
              };
            }
            const value = Reflect.get(inner, key, inner);
            return typeof value === 'function' ? value.bind(inner) : value;
          }
        });
      };
    }
    if (property === 'exec') {
      return (...args) => {
        const result = target.exec(...args);
        dirtyVersion++;
        return result;
      };
    }
    if (property === 'transaction') {
      return (callback) => target.transaction((...args) => callback(...args));
    }
    const value = Reflect.get(target, property, target);
    return typeof value === 'function' ? value.bind(target) : value;
  }
});

export async function persistPendingWrites() {
  if (!store || dirtyVersion <= persistedVersion) return;
  await store.persistDatabase(nativeDb, () => dirtyVersion, persistedRef, (version) => {
    persistedVersion = Math.max(persistedVersion, version);
    persistedRef.current = persistedVersion;
  }, databasePath);
}

// In locale SQLite è già persistente sul disco del PC. In cloud il server
// attende il commit cifrato GitHub all'avvio e prima di ogni risposta di scrittura.
export async function persistInitialDatabase() {
  if (store) await persistPendingWrites();
}

export async function downloadEncryptedBackup() {
  if (!store) throw new Error('Archivio GitHub non configurato.');
  await persistPendingWrites();
  const archive = await store.getEncryptedArchive();
  if (!archive) throw new Error('Archivio GitHub non presente.');
  return archive;
}

export default trackedDb;



