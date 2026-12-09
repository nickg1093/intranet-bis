import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

test('DA ASS: migrazione SQLite con orari assenti, ID, contatori, serie e indici preservati',()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'da-ass-migration-'));
 try{
  const file=path.join(dir,'legacy.db');
  const db=new Database(file);
  db.exec(`
   CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT,matricola TEXT UNIQUE,nome TEXT,cognome TEXT,email TEXT,password_hash TEXT);
   INSERT INTO users VALUES(7,'7','Demo','Test','migration@example.invalid','hash');
   CREATE TABLE personal_shifts(
    id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shift_date TEXT NOT NULL,code TEXT NOT NULL,kind TEXT NOT NULL DEFAULT 'work',
    start_time TEXT NOT NULL,end_time TEXT NOT NULL,paid_minutes INTEGER NOT NULL,
    break_start TEXT,break_end TEXT,note TEXT NOT NULL DEFAULT '',extras_json TEXT NOT NULL DEFAULT '{}',
    series_id TEXT,color TEXT NOT NULL DEFAULT 'blue',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((break_start IS NULL) = (break_end IS NULL)));
   CREATE INDEX idx_personal_shifts_user_date ON personal_shifts(user_id,shift_date,id);
   CREATE INDEX idx_test_color ON personal_shifts(color);
   INSERT INTO personal_shifts(id,user_id,shift_date,code,kind,start_time,end_time,paid_minutes,break_start,break_end,note,extras_json,series_id,color,created_at)
   VALUES(31,7,'2026-12-08','LAA1','work','06:15','12:45',390,'08:00','08:15','nota privata','{"meal":1,"__auto":0}','serie-esistente','green','2026-12-01 09:00:00'),
    (34,7,'2026-12-09','Riposo','rest','00:00','00:00',0,NULL,NULL,'','{}',NULL,'blue','2026-12-01 09:00:00');
   UPDATE sqlite_sequence SET seq=70 WHERE name='personal_shifts';
  `);
  const original=db.prepare('SELECT * FROM personal_shifts ORDER BY id').all();
  db.close();
  const script=`
   import assert from 'node:assert/strict';
   import db from './src/config/database.js';
   const existing=db.prepare('SELECT * FROM personal_shifts ORDER BY id').all();
   assert.deepEqual(existing,JSON.parse(process.env.DA_ASS_ORIGINAL));
   assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name='idx_test_color'").get());
   const put=db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes) VALUES(7,'2026-12-10',?,'work',?,?,?)");
   assert.throws(()=>put.run('LAA2',null,null,null),/CHECK/);
   assert.throws(()=>put.run('DA ASS',null,'18:00',null),/CHECK/);
   const id=put.run('DA ASS',null,null,null).lastInsertRowid;assert.equal(Number(id),71);
   assert.deepEqual(db.prepare('SELECT start_time,end_time,paid_minutes FROM personal_shifts WHERE id=?').get(id),{start_time:null,end_time:null,paid_minutes:null});
   assert.deepEqual(db.pragma('foreign_key_check'),[]);
   assert.equal(db.pragma('integrity_check')[0].integrity_check,'ok');
   db.close();`;
  const child=spawnSync(process.execPath,['--input-type=module','-e',script],{
   cwd:path.resolve(import.meta.dirname,'..'),env:{...process.env,NODE_ENV:'test',DB_PATH:file,GITHUB_TOKEN:'',GITHUB_DATA_REPO:'',DATA_ENCRYPTION_KEY:'',DA_ASS_ORIGINAL:JSON.stringify(original)},encoding:'utf8',timeout:30000
  });assert.equal(child.status,0,child.stderr);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
