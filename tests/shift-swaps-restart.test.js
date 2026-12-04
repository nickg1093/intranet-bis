// Two actual process restarts on a disposable SQLite database, with a v33-like
// schema and a completed v34 receipt. No remote archive or production data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

test('Cambio turni: additive receipt migration and account recovery across process restarts',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'swap-restart-'));
 const operation=randomUUID();
 const env={...process.env,DB_PATH:path.join(dir,'restart.db'),NODE_ENV:'test',GITHUB_TOKEN:'',GITHUB_DATA_REPO:'',SWAP_RESTART_KEY:operation};
 const cwd=fileURLToPath(new URL('../',import.meta.url));
 const setup=`
 import assert from 'node:assert/strict';
 const fixed=Date.parse('2026-12-04T10:00:00Z'),NativeDate=Date;
 globalThis.Date=class extends NativeDate{constructor(...a){super(...(a.length?a:[fixed]));}static now(){return fixed;}};
 const {default:db}=await import('./src/config/database.js');
 const {policies,policyHash}=await import('./src/services/privacy.js');
 const privacy=await import('./src/services/shift-swaps-privacy.service.js');
 const service=await import('./src/services/shift-swaps.service.js');
 const key=process.env.SWAP_RESTART_KEY,date='2026-12-08';
 const user=()=>db.prepare("SELECT id FROM users WHERE matricola='SWRESTART'").get().id;
 `;
 const run=body=>execFileSync(process.execPath,['--input-type=module','-e',setup+'\n'+body],{cwd,env,encoding:'utf8',timeout:30000});
 try{
  run(`
   const id=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,group_name) VALUES('SWRESTART','Synthetic','Restart','restart@example.invalid','not-a-password',1,CURRENT_TIMESTAMP,'captain','Test')").run().lastInsertRowid;
   db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
   privacy.recordSwapConsent(id,'accept',privacy.swapPolicy.version,privacy.swapPolicyHash);
   privacy.recordRosterConsent(id,'accept',privacy.rosterPolicy.version,privacy.rosterPolicyHash);
   db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note) VALUES(?,?,'LAA1','work','06:15','12:45',390,'synthetic private note')").run(id,date);
   // Remove only the new schema from the disposable fixture, mimicking v33.
   db.exec('DROP TABLE shift_swap_roster_receipts');
   db.close();
  `);
  run(`
   const id=user();
   assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name='shift_swap_roster_receipts'").get());
   assert.equal(db.prepare('SELECT note FROM personal_shifts WHERE user_id=? AND shift_date=?').get(id,date).note,'synthetic private note');
   assert.equal(service.registerRecovery(id,{id:key,kind:'share'}).id,key);
   assert.equal(service.accountRecovery(id).items[0].recorded,false);
   const preview=service.previewRosterRange(id,{from:date,to:date});
   const body={from:date,to:date,dates:[date],token:preview.token,operation_id:key};
   assert.deepEqual(service.recordRosterOperation(id,'share',body,null,()=>service.shareRosterRange(id,body)),{shared:1,already:0});
   assert.equal(service.accountRecovery(id).items[0].recorded,true);
   // Store the exact synthetic request only in a local test fixture for replay.
   db.prepare('INSERT INTO app_settings(key,value) VALUES(?,?)').run('swap_restart_test_body',JSON.stringify(body));
   db.close();
  `);
  run(`
   const id=user(),body=JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='swap_restart_test_body'").get().value);
   assert.deepEqual(service.accountRecovery(id).items,[{id:key,recorded:true,type:'roster',kind:'share',status:'recorded'}]);
   assert.deepEqual(service.recordRosterOperation(id,'share',body,null,()=>{throw Error('Replay must never apply a second mutation');}),{shared:1,already:0});
   assert.equal(service.rosterState(id).mine.length,1);
   service.acknowledgeRecovery(id,{ids:[key]});
   assert.deepEqual(service.accountRecovery(id).items,[]);
   assert.deepEqual(service.recordRosterOperation(id,'share',body,null,()=>{throw Error('Acknowledged replay must not apply');}),{shared:1,already:0});
   privacy.recordRosterConsent(id,'revoke',privacy.rosterPolicy.version,privacy.rosterPolicyHash);
   assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_roster_receipts WHERE user_id=?').get(id).n,0);
   assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_roster WHERE user_id=?').get(id).n,0);
   assert.equal(db.prepare('SELECT count(*) n FROM personal_shifts WHERE user_id=?').get(id).n,1);
   assert.equal(privacy.swapConsent(id).choice,'accept');
   assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
   assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
   db.close();
  `);
 }finally{await rm(dir,{recursive:true,force:true});}
});
