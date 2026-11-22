import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

test('migrazione notifiche conserva le righe esistenti e crea le nuove tabelle',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'intranet-notification-migration-'));
  const file=path.join(dir,'old.db');
  try{
    const legacy=new Database(file);
    legacy.exec("CREATE TABLE user_notifications(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,report_id INTEGER,event_type TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,read_at TEXT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)");
    legacy.prepare("INSERT INTO user_notifications(user_id,event_type,title,body) VALUES(?,?,?,?)").run(1,'legacy','Notifica precedente','Conservare');
    legacy.close();
    const script=[
      "import db from './src/config/database.js';",
      "const row=db.prepare('SELECT id,title,body FROM user_notifications').get();",
      "if(row.id!==1 || row.body!=='Conservare')throw Error('Legacy data lost');",
      "const cols=new Set(db.prepare('PRAGMA table_info(user_notifications)').all().map(c=>c.name));",
      "for(const name of ['boat_id','service_date','event_key'])if(!cols.has(name))throw Error('Missing '+name);",
      "for(const name of ['notification_preferences','push_subscriptions','machine_assignment_events'])",
      "  if(!db.prepare(\"SELECT 1 FROM sqlite_master WHERE name=?\").get(name))throw Error('Missing table '+name);",
      "db.close();"
    ].join('\n');
    const p=spawnSync(process.execPath,['--input-type=module','-e',script],{
      cwd:process.cwd(),encoding:'utf8',timeout:18000,
      env:{...process.env,DB_PATH:file,NODE_ENV:'test',GITHUB_TOKEN:'',GITHUB_DATA_REPO:''}
    });
    assert.equal(p.status,0,p.stderr||p.stdout);
  }finally{await rm(dir,{recursive:true,force:true});}
});
