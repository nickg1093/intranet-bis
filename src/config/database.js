/**
 * SQLite locale come cache transazionale dell'applicazione.
 * In produzione il database viene ripristinato e cifrato su GitHub prima che
 * il server accetti richieste; il file di lavoro resta sul filesystem effimero.
 */
import 'dotenv/config';
import Database from 'better-sqlite3';
import {DA_ASS} from '../../public/js/shift-assignment.js';
import { swapSchemaObjects, swapSchema } from './shift-swaps-schema.js';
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

if (process.env.NODE_ENV === 'production' && !isGitHubStoreConfigured()) {
  throw new Error('Archivio non configurato: servono GITHUB_TOKEN, DATA_ENCRYPTION_KEY e GITHUB_DATA_REPO.');
}

const store = isGitHubStoreConfigured() ? createGitHubStore() : null;
await mkdir(path.dirname(databasePath), { recursive: true });
if (store) await store.restore(databasePath);

const nativeDb = new Database(databasePath);
nativeDb.pragma('journal_mode = WAL');
nativeDb.pragma('foreign_keys = ON');
nativeDb.pragma('secure_delete = ON');
nativeDb.pragma('cache_size = -8192');
const requiredSchemaObjects = new Set([
  ...swapSchemaObjects, 'shift_catalog_reports', 'idx_catalog_reports_status', 'notification_admin_reads', 'notification_notice_reads', 'notification_notice_presentations',
  'users', 'otps', 'assisted_otp_requests', 'assisted_otp_audit', 'registration_attempts', 'boats', 'reports', 'report_updates', 'boat_favorites', 'user_notifications', 'tide_observations', 'app_settings',
  'machine_boats', 'machine_operational_days', 'meteo_observations', 'user_discussion_reads',
  'idx_reports_boat_created', 'idx_updates_report_created', 'idx_notifications_user_created'
]);
const existingSchemaObjects = new Set(
  nativeDb.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index')").all().map(row => row.name)
);
const assignmentConstraint = `CHECK ((start_time IS NOT NULL AND end_time IS NOT NULL AND paid_minutes IS NOT NULL) OR (kind='work' AND upper(trim(code))='${DA_ASS}' AND start_time IS NULL AND end_time IS NULL AND paid_minutes IS NULL))`;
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
    ,session_version INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS otps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL,
    code TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT,
    expires_at DATETIME NOT NULL
  );
  CREATE TABLE IF NOT EXISTS assisted_otp_requests (
    otp_id INTEGER PRIMARY KEY REFERENCES otps(id) ON DELETE CASCADE,
    reference_hash TEXT NOT NULL UNIQUE,
    issued_at TEXT,
    attempts INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS assisted_otp_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER NOT NULL,
    purpose TEXT NOT NULL,
    target_matricola TEXT NOT NULL,
    reference_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    completed_at TEXT
  );
  CREATE TABLE IF NOT EXISTS registration_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    otp_id INTEGER UNIQUE REFERENCES otps(id) ON DELETE SET NULL,
    matricola TEXT NOT NULL,
    nome TEXT NOT NULL,
    cognome TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    created_at TEXT NOT NULL,
    last_send_at TEXT NOT NULL,
    delivery TEXT NOT NULL CHECK(delivery IN ('pending','accepted','unconfirmed'))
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
  CREATE TABLE IF NOT EXISTS notification_notice_reads (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    notice_id TEXT NOT NULL,
    read_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(user_id,notice_id)
  );
  CREATE TABLE IF NOT EXISTS notification_notice_presentations (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    notice_id TEXT NOT NULL,
    shown_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(user_id,notice_id)
  );
  CREATE TABLE IF NOT EXISTS notification_admin_reads (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_key TEXT NOT NULL,
    read_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(user_id,item_key)
  );
  CREATE TABLE IF NOT EXISTS tide_observations (
    observed_at TEXT PRIMARY KEY,
    value_cm REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS meteo_observations (
    source TEXT NOT NULL CHECK (source IN ('veporto','cpsm','metar')),
    metric TEXT NOT NULL, station TEXT NOT NULL, observed_at TEXT NOT NULL,
    value REAL NOT NULL, gust REAL, direction REAL,
    qualifier TEXT NOT NULL DEFAULT 'exact' CHECK (qualifier IN ('exact','lower','upper')),
    code TEXT,
    PRIMARY KEY (source, metric, station, observed_at)
  );
  CREATE INDEX IF NOT EXISTS idx_meteo_observations_time ON meteo_observations(observed_at);
  CREATE TABLE IF NOT EXISTS privacy_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL, choice TEXT NOT NULL, version TEXT NOT NULL,
    policy_hash TEXT NOT NULL, policy_text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_privacy_user_purpose ON privacy_events(user_id,purpose,id DESC);
  CREATE TABLE IF NOT EXISTS privacy_erasure_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS personal_shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shift_date TEXT NOT NULL,
    code TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'work',
    start_time TEXT,
    end_time TEXT,
    paid_minutes INTEGER,
    break_start TEXT,
    break_end TEXT,
    note TEXT NOT NULL DEFAULT '',
    extras_json TEXT NOT NULL DEFAULT '{}',
    series_id TEXT,
    color TEXT NOT NULL DEFAULT 'blue',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((break_start IS NULL) = (break_end IS NULL)),
    ${assignmentConstraint}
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
  CREATE TABLE IF NOT EXISTS user_discussion_reads (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    boat_id INTEGER NOT NULL REFERENCES boats(id) ON DELETE CASCADE,
    last_read_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, boat_id)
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
  CREATE INDEX IF NOT EXISTS idx_reports_boat_created ON reports(boat_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_updates_report_created ON report_updates(report_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON user_notifications(user_id, created_at DESC);
`);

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
  ,['session_version', 'INTEGER NOT NULL DEFAULT 0']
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
 // Preserve every existing row, ID, series, index, trigger and AUTOINCREMENT
 // high-water mark. Historical timed entries are not silently rewritten.
 const assignmentSchemaMigrated = nativeDb.prepare('PRAGMA table_info(personal_shifts)').all()
   .some(c=>['start_time','end_time','paid_minutes'].includes(c.name)&&c.notnull);
 if(assignmentSchemaMigrated) nativeDb.transaction(()=>{
   const schema=nativeDb.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='personal_shifts'").get().sql;
   const objects=nativeDb.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='personal_shifts' AND type IN ('index','trigger') AND sql IS NOT NULL").all();
   const columns=nativeDb.prepare('PRAGMA table_info(personal_shifts)').all().map(c=>'"'+c.name.replaceAll('"','""')+'"').join(',');
   const sequence=nativeDb.prepare("SELECT seq FROM sqlite_sequence WHERE name='personal_shifts'").get()?.seq||0;
   let definition=schema.replace(/^CREATE TABLE(?: IF NOT EXISTS)? "?personal_shifts"?/i,'CREATE TABLE personal_shifts_assignment_migration');
   if(definition===schema)throw new Error('Schema calendario non riconosciuto');
   definition=definition.replace(/\b(start_time\s+TEXT|end_time\s+TEXT|paid_minutes\s+INTEGER)\s+NOT NULL\b/gi,'$1');
   definition=definition.replace(/\)\s*$/,`, ${assignmentConstraint})`);
   nativeDb.exec(definition);
   nativeDb.exec('INSERT INTO personal_shifts_assignment_migration ('+columns+') SELECT '+columns+' FROM personal_shifts');
   nativeDb.exec('DROP TABLE personal_shifts; ALTER TABLE personal_shifts_assignment_migration RENAME TO personal_shifts;');
   for(const {sql} of objects)nativeDb.exec(sql);
   if(sequence){
     const current=nativeDb.prepare("SELECT seq FROM sqlite_sequence WHERE name='personal_shifts'").get();
     if(!current)nativeDb.prepare("INSERT INTO sqlite_sequence(name,seq) VALUES('personal_shifts',?)").run(sequence);
     else if(current.seq<sequence)nativeDb.prepare("UPDATE sqlite_sequence SET seq=? WHERE name='personal_shifts'").run(sequence);
   }
   if(nativeDb.pragma('foreign_key_check').length)throw new Error('Relazioni calendario non valide dopo migrazione');
 })();
let absenceMigrated = false;
if (!nativeDb.prepare("SELECT 1 FROM app_settings WHERE key='generic_absence_v1'").get()) {
  nativeDb.transaction(() => {
    nativeDb.prepare("UPDATE personal_shifts SET kind='absence',code='Assenza generica' WHERE kind IN ('leave','sickness','injury','law104')").run();
    nativeDb.prepare(`UPDATE shift_recurrence_rules SET template_json=json_set(template_json,'$.kind','absence','$.code','Assenza generica')
      WHERE json_extract(template_json,'$.kind') IN ('leave','sickness','injury','law104')`).run();
    nativeDb.prepare("INSERT INTO app_settings(key,value) VALUES ('generic_absence_v1','1')").run();
  })();
  absenceMigrated = true;
}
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
// Storico assegnazioni macchina: indipendente dal sistema notifiche eliminato.
const assignmentHistoryMissing = !existingSchemaObjects.has('machine_assignment_events') || !existingSchemaObjects.has('machine_boat_changes') || !existingSchemaObjects.has('machine_assignment_band_events');
nativeDb.exec(`
  CREATE TABLE IF NOT EXISTS machine_assignment_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    service_date TEXT NOT NULL,
    machine_code TEXT NOT NULL,
    old_boat_id INTEGER,
    new_boat_id INTEGER,
    changed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    source TEXT NOT NULL CHECK(source IN ('manual','copy')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_machine_assignment_events_day
    ON machine_assignment_events(service_date, id DESC);

  CREATE TABLE IF NOT EXISTS machine_operational_days (
    service_date TEXT NOT NULL,
    machine_code TEXT NOT NULL,
    confirmed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    confirmed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(service_date,machine_code)
  );
  CREATE TABLE IF NOT EXISTS machine_boat_changes (
    service_date TEXT NOT NULL,
    machine_code TEXT NOT NULL,
    from_second INTEGER NOT NULL CHECK(from_second >= 0),
    boat_id INTEGER REFERENCES boats(id) ON DELETE RESTRICT,
    anchor_kind TEXT NOT NULL CHECK(anchor_kind IN ('departure','stop','time')),
    trip_id TEXT,
    stop_sequence INTEGER,
    stop_id TEXT,
    anchor_time TEXT,
    updated_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(service_date,machine_code,from_second),
    CHECK((anchor_kind='time' AND trip_id IS NULL AND stop_sequence IS NULL) OR
          (anchor_kind IN ('departure','stop') AND trip_id IS NOT NULL AND stop_sequence IS NOT NULL AND anchor_time IS NOT NULL))
  );
  CREATE INDEX IF NOT EXISTS idx_machine_boat_changes_day ON machine_boat_changes(service_date,machine_code);
  CREATE TABLE IF NOT EXISTS machine_assignment_band_events (
    event_id INTEGER PRIMARY KEY REFERENCES machine_assignment_events(id) ON DELETE CASCADE,
    operation TEXT NOT NULL CHECK(operation IN ('add','correct','remove')),
    from_second INTEGER NOT NULL,
    through_second INTEGER NOT NULL,
    before_json TEXT NOT NULL,
    after_json TEXT NOT NULL
  );
`);
nativeDb.exec(`CREATE TABLE IF NOT EXISTS user_notice_preferences (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notice_id TEXT NOT NULL, version TEXT NOT NULL, PRIMARY KEY(user_id,notice_id)
)`);
nativeDb.exec(`CREATE TABLE IF NOT EXISTS privacy_notice_documents (
  hash TEXT PRIMARY KEY, version TEXT NOT NULL, html TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`);
const boatAttributesAdded=!nativeDb.prepare('PRAGMA table_info(boats)').all().some(column=>column.name==='attributes_json');
if(boatAttributesAdded)nativeDb.exec("ALTER TABLE boats ADD COLUMN attributes_json TEXT NOT NULL DEFAULT '[]'");
nativeDb.exec(`CREATE TABLE IF NOT EXISTS tide_sensor_observations (
  source TEXT NOT NULL, station TEXT NOT NULL, observed_at TEXT NOT NULL,
  value_cm REAL NOT NULL, PRIMARY KEY(source,station,observed_at)
);
CREATE INDEX IF NOT EXISTS idx_tide_sensor_time ON tide_sensor_observations(observed_at);
CREATE TABLE IF NOT EXISTS user_ui_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  home_order TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS user_shift_colors (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preference_key TEXT NOT NULL, color TEXT NOT NULL, uses INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL, PRIMARY KEY(user_id,preference_key)
)`);
nativeDb.exec(swapSchema);
nativeDb.exec(`
CREATE TABLE IF NOT EXISTS shift_catalog_reports (
 id INTEGER PRIMARY KEY,
 user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
 payload_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_catalog_reports_status ON shift_catalog_reports(status,id);
`);
let dirtyVersion = !existingSchemaObjects.has('tide_sensor_observations') || boatAttributesAdded || !existingSchemaObjects.has('user_ui_preferences') || !existingSchemaObjects.has('user_shift_colors') || !existingSchemaObjects.has('user_notice_preferences') || !existingSchemaObjects.has('privacy_notice_documents') || absenceMigrated || schemaNeedsMigration || boatSchemaNeedsMigration || boatFieldsAdded || userSchemaNeedsMigration || adminBootstrapped ||
  !existingSchemaObjects.has('privacy_erasure_jobs') || !existingSchemaObjects.has('privacy_events') || !existingSchemaObjects.has('personal_shifts') || shiftKindAdded || shiftExtrasAdded || shiftColorAdded || assignmentSchemaMigrated || chatRepliesAdded || !existingSchemaObjects.has('boat_chat_messages') || !existingSchemaObjects.has('shift_recurrence_rules') || chatImported ||
  assignmentHistoryMissing ? 1 : 0;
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

let archiveConflict = null;
const archiveConflictListeners = new Set();
export function hasArchiveConflict() { return archiveConflict !== null; }
export function onArchiveConflict(listener) {
  archiveConflictListeners.add(listener);
  if (archiveConflict) queueMicrotask(() => listener(archiveConflict));
  return () => archiveConflictListeners.delete(listener);
}

export async function persistPendingWrites() {
  if (archiveConflict) throw archiveConflict;
  if (!store || dirtyVersion <= persistedVersion) return;
  try { await store.persistDatabase(nativeDb, () => dirtyVersion, persistedRef, (version) => {
    persistedVersion = Math.max(persistedVersion, version);
    persistedRef.current = persistedVersion;
  }, databasePath); } catch (error) {
    if (error.status === 409 && !archiveConflict) {
      archiveConflict = error;
      for (const listener of archiveConflictListeners) queueMicrotask(() => listener(error));
    }
    throw error;
  }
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



