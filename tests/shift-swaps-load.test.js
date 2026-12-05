// Concurrent authenticated requests against disposable data, never production.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import jwt from 'jsonwebtoken';

test('BETA load: 100 colleagues, selective roster, concurrent proposals and single agreement',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-04T10:00:00Z')});
 const dir=await mkdtemp(path.join(os.tmpdir(),'swaps-load-'));
 process.env.DB_PATH=path.join(dir,'test.sqlite');process.env.NODE_ENV='test';process.env.SWAP_TEST_LEGACY_API='1';process.env.GITHUB_TOKEN='';process.env.GITHUB_DATA_REPO='';
 const {default:db}=await import('../src/config/database.js');
 const {default:app}=await import('../src/app.js');
 const {getJwtSecret}=await import('../src/config/security.js');
 const {policies,policyHash}=await import('../src/services/privacy.js');
 const {swapPolicy,swapPolicyHash,rosterPolicy,rosterPolicyHash,recordSwapConsent,recordRosterConsent}=await import('../src/services/shift-swaps-privacy.service.js');
 const {syncAutoRoster,createRequest,rosterPeriod,rosterState,board,history,linkedRequest,setPrefs}=await import('../src/services/shift-swaps.service.js');
 const {addDays}=await import('../src/services/shift-math.js');
 const users=[],start='2026-12-08',end=addDays(start,13);
 const dayList=Array.from({length:14},(_,i)=>addDays(start,i));
 const insert=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,group_name) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,?,?)");
 const shift=db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note) VALUES(?,?,?,?,?,?,?,?)");
 let peak=process.memoryUsage().rss;const sample=()=>{peak=Math.max(peak,process.memoryUsage().rss);};
 const timings=[],byEndpoint=new Map();
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port+'/api/shift-swaps';
 const call=async(u,url='',method='GET',body)=>{
  const t0=performance.now();
  const response=await fetch(base+url,{method,headers:{Cookie:'auth_token='+u.token,'Content-Type':'application/json','X-Shift-Swap-Account':u.scope,'X-Shift-Swap-Access':u.access},body:body===undefined?undefined:JSON.stringify(body)});
  const json=await response.json(),elapsed=performance.now()-t0;timings.push(elapsed);const key=method+' '+(url.split('?')[0]||'/').replace(/\/[0-9a-f-]{36}(?=\/|$)/ig,'/:id');if(!byEndpoint.has(key))byEndpoint.set(key,[]);byEndpoint.get(key).push(elapsed);sample();
  return {status:response.status,json};
 };
 try{
  for(let i=0;i<100;i++){
   const role=i<60?'captain':'sailor',id=insert.run('LOAD'+i,'Synthetic','User'+i,'load'+i+'@example.invalid','not-a-login-password',role,'Generale').lastInsertRowid;
   db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
   recordSwapConsent(id,'accept',swapPolicy.version,swapPolicyHash);
   recordRosterConsent(id,'accept',rosterPolicy.version,rosterPolicyHash);
   users.push({id,role,token:jwt.sign({id},getJwtSecret(),{expiresIn:'12h'})});
   const code=i===0?'LAA1':'LAA2';
   for(const date of dayList)shift.run(id,date,code,'work',i===0?'06:00':'10:15',i===0?'12:30':'18:10',i===0?390:445,'Private synthetic note');
   assert.deepEqual(syncAutoRoster(id),{updated:14,removed:0});
   sample();
  }
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_roster').get().n,1400);
  const target=randomUUID();createRequest(users[0].id,{id:target,offer:{kind:'work',from:start,code:'LAA1'},wanted:{mode:'same'},calendar:true});
  for(const u of users.slice(1))createRequest(u.id,{id:randomUUID(),offer:{kind:'work',from:start,code:'LAA2'},wanted:{mode:'same'},calendar:true});
  // Measure the real read-only access probe separately from operational HTTP.
  const accessTimes=[],beforeAccess=db.prepare('SELECT total_changes() n').get().n;
  for(let batch=0;batch<100;batch+=20){
   await Promise.all(users.slice(batch,batch+20).map(async u=>{
    const start=performance.now(),response=await fetch(base+'/consent',{headers:{Cookie:'auth_token='+u.token}});
    const state=await response.json();accessTimes.push(performance.now()-start);sample();
    assert.equal(response.status,200);assert.equal(state.state.choice,'accept');assert.equal(state.qualification,u.role);
    assert.match(state.account_scope,/^[a-f0-9]{64}$/);assert.match(state.access_revision,/^[a-f0-9]{64}$/);
    u.scope=state.account_scope;u.access=state.access_revision;
   }));
  }
  assert.equal(new Set(users.map(u=>u.scope)).size,100);assert.equal(new Set(users.map(u=>u.access)).size,100);
  assert.equal(db.prepare('SELECT total_changes() n').get().n,beforeAccess);
  accessTimes.sort((a,b)=>a-b);
  console.log('SWAP_ACCESS_LOAD '+JSON.stringify({users:100,parallel:20,requests:accessTimes.length,p95ms:Math.round(accessTimes[Math.ceil(accessTimes.length*.95)-1]),maxMs:Math.round(accessTimes.at(-1)),writes:0}));
  // The actual authenticated HTTP handlers, including JSON parsing and ACL.
  for(let batch=0;batch<100;batch+=20){
   const part=users.slice(batch,batch+20);
   const responses=await Promise.all(part.map(u=>call(u,'/roster?date='+start)));
   for(const [i,r] of responses.entries()){
    assert.equal(r.status,200);assert.equal(r.json.items.length,part[i].role==='captain'?59:39);
    assert.ok(r.json.items.every(x=>x.owner.qualification===part[i].role));
    assert.doesNotMatch(JSON.stringify(r.json),/Private synthetic note|source_json|password_hash|example\.invalid/);
   }
   const boards=await Promise.all(part.map(u=>call(u)));
   for(const [i,r] of boards.entries()){
    assert.equal(r.status,200);assert.equal(r.json.board.length,part[i].role==='captain'?59:39);
    assert.ok(r.json.board.every(x=>x.owner.qualification===part[i].role));
   }
  }
  const beforePeriod=process.memoryUsage().rss;
  const periodStart=performance.now();
  const periodResponses=await Promise.all(users.slice(0,20).map(u=>call(u,'/roster/period?from='+start+'&to='+end)));
  assert.ok(periodResponses.every(r=>r.status===200&&r.json.items.length===25&&r.json.hasNext===true&&r.json.items.every(p=>p.entries.length===14)));
  const pages=await Promise.all([2,3].map(page=>call(users[0],'/roster/period?from='+start+'&to='+end+'&page='+page)));
  assert.equal(pages[0].json.items.length,25);assert.equal(pages[1].json.items.length,9);assert.equal(pages[1].json.hasNext,false);
  const allNames=[...periodResponses[0].json.items,...pages[0].json.items,...pages[1].json.items].map(x=>x.owner.name);assert.equal(new Set(allNames).size,59);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_roster').get().n,1400);
  console.log('SWAP_PERIOD_LOAD '+JSON.stringify({parallel:20,days:14,perPage:25,elapsedMs:Math.round(performance.now()-periodStart),beforeRssMiB:Math.round(beforePeriod/1048576),peakRssMiB:Math.round(peak/1048576)}));
  // Match and public-card equivalence under the same high-cardinality fixture.
  setPrefs(users[0].id,{matching:true,calendar_check:false});
  const match=board(users[0].id);
  assert.equal(match.compatible.length,59);
  assert.deepEqual(match.compatible,match.board);
  for(const item of match.board){
   const {own,...linked}=linkedRequest(users[0].id,item.id);
   assert.equal(own,false);assert.deepEqual(linked,item);
  }
  setPrefs(users[0].id,{matching:false,calendar_check:false});
  const peers=users.slice(1,21),draft={offer:{kind:'work',from:start,code:'LAA2'},calendar:true};
  const previews=await Promise.all(peers.map(u=>call(u,'/requests/'+target+'/preview','POST',draft)));
  assert.ok(previews.every(x=>x.status===200));
  const proposals=peers.map((u,i)=>({u,id:randomUUID(),review_token:previews[i].json.review_token}));
  const submitted=await Promise.all(proposals.map(p=>call(p.u,'/requests/'+target+'/proposals','POST',{...draft,id:p.id,review_token:p.review_token})));
  assert.ok(submitted.every(x=>x.status===200),JSON.stringify(submitted.filter(x=>x.status!==200)));
  const repeated=await Promise.all(proposals.map(p=>call(p.u,'/requests/'+target+'/proposals','POST',{...draft,id:p.id,review_token:p.review_token})));
  assert.ok(repeated.every(x=>x.status===200));
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_proposals WHERE request_id=?').get(target).n,20);
  const accepted=await Promise.all(proposals.map(p=>call(users[0],'/proposals/'+p.id+'/action','POST',{action:'accept'})));
  assert.equal(accepted.filter(x=>x.status===200).length,1);
  assert.equal(accepted.filter(x=>x.status===409).length,19);
  assert.equal(db.prepare("SELECT count(*) n FROM shift_swap_proposals WHERE request_id=? AND status='agreed'").get(target).n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM shift_swap_proposals WHERE request_id=? AND status='rejected'").get(target).n,19);
  {
   const winner=proposals[accepted.findIndex(x=>x.status===200)].u;
   const device=()=>({...winner,token:jwt.sign({id:winner.id,device:randomUUID()},getJwtSecret(),{expiresIn:'12h'})});
   const devices=[device(),device(),device()];
   const notices=await Promise.all(peers.map(u=>call(u,'/activity')));
   assert.ok(notices.every(x=>x.status===200&&x.json.events.some(e=>!e.read)));
   const initialActivity=await call(devices[0],'/activity'),activityIds=initialActivity.json.events.filter(e=>!e.read).map(e=>e.id);
   assert.ok(activityIds.length>0);
   const receipts=await Promise.all(devices.slice(0,2).map(u=>call(u,'/activity/read','POST',{account_id:winner.id,ids:activityIds})));
   assert.ok(receipts.every(x=>x.status===200));
   const synced=await call(devices[2],'/activity');
   assert.equal(synced.json.unread,0);assert.equal(synced.json.actions,initialActivity.json.actions);
   const another=peers.find(x=>x.id!==winner.id);assert.ok((await call(another,'/activity')).json.unread>0);
   assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_activity_reads WHERE user_id=?').get(winner.id).n,activityIds.length);
  }
  // Repeated reads in the same process, beyond the initial warm-up.
  const baselineRss=Math.round(process.memoryUsage().rss/1048576),samples=[];
  for(let round=0;round<6;round++){
   const batch=users.slice(round*10,round*10+20);
   const results=await Promise.all(batch.flatMap(u=>[call(u),call(u,'/roster/period?from='+start+'&to='+end)]));
   assert.ok(results.every(x=>x.status===200));
   samples.push({round:round+1,rssMiB:Math.round(process.memoryUsage().rss/1048576),heapMiB:Math.round(process.memoryUsage().heapUsed/1048576)});
  }
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_roster').get().n,1400);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_proposals WHERE request_id=?').get(target).n,20);
  assert.ok(peak<400*1048576,'Synthetic load exceeded 400 MiB RSS');
  console.log('SWAP_REPEATED_LOAD '+JSON.stringify({baselineRss,samples,requests:timings.length,parallel:40,peakRssMiB:Math.round(peak/1048576)}));
  console.log('SWAP_ENDPOINT_METRICS '+JSON.stringify(Object.fromEntries([...byEndpoint].map(([key,v])=>{v.sort((a,b)=>a-b);return [key,{count:v.length,p50ms:Math.round(v[Math.ceil(v.length*.5)-1]),p95ms:Math.round(v[Math.ceil(v.length*.95)-1]),maxMs:Math.round(v.at(-1))}];}))));
  const sorted=timings.sort((a,b)=>a-b),p95=sorted[Math.ceil(sorted.length*.95)-1];
  console.log('SWAP_LOAD_METRICS '+JSON.stringify({users:100,sharedDates:1400,requests:sorted.length,parallel:40,p95ms:Math.round(p95),maxMs:Math.round(sorted.at(-1)),peakRssMiB:Math.round(peak/1048576),agreements:1}));
  // Exercise the same services directly to extend the test without weakening
  // or exhausting the HTTP limiter (600 requests per 15 min/account).
  const readStart=performance.now(),changes=db.prepare('SELECT total_changes() n').get().n;
  const monthlyEnd=addDays(start,30),readSamples=[];let readCount=0,readPeak=process.memoryUsage().rss;
  const readSample=()=>{readPeak=Math.max(readPeak,process.memoryUsage().rss);};
  for(let round=0;round<20;round++){
   for(let j=0;j<20;j++){
    const u=users[(round*20+j)%users.length];
    const monthly=rosterPeriod(u.id,start,monthlyEnd,1);
    assert.equal(monthly.items.length,25);
    assert.ok(monthly.items.every(p=>p.owner.qualification===u.role&&p.entries.length===14));
    const b=board(u.id);
    assert.ok(b.board.every(x=>x.owner.qualification===u.role));
    const h=history(u.id,{type:'requests',state:'all',page:1});
    assert.equal(h.items.length,1);
    readCount+=3;readSample();
   }
   await new Promise(resolve=>setImmediate(resolve));
   if((round+1)%5===0)readSamples.push({round:round+1,rssMiB:Math.round(process.memoryUsage().rss/1048576),heapMiB:Math.round(process.memoryUsage().heapUsed/1048576)});
  }
  assert.equal(db.prepare('SELECT total_changes() n').get().n,changes,'Read-only services must not mutate SQLite');
  assert.ok(readPeak<400*1048576,'Extended synthetic reads exceeded 400 MiB RSS');
  console.log('SWAP_EXTENDED_READS '+JSON.stringify({reads:readCount,rounds:20,users:100,monthlyDays:31,durationMs:Math.round(performance.now()-readStart),peakRssMiB:Math.round(readPeak/1048576),samples:readSamples,writes:0}));
  // Bulk own-roster validation must detect a changed calendar immediately,
  // even when a previous read returned an unchanged snapshot.
  const changed=users[31],before=rosterState(changed.id);
  assert.equal(before.mine.length,14);assert.ok(before.mine.every(s=>s.current));
  const privateShift=db.prepare('SELECT id FROM personal_shifts WHERE user_id=? AND shift_date=?').get(changed.id,start).id;
  db.prepare('UPDATE personal_shifts SET paid_minutes=444 WHERE id=?').run(privateShift);
  const changedView=rosterState(changed.id);
  assert.equal(changedView.mine.filter(s=>s.current).length,13);
  assert.equal(changedView.mine.find(s=>s.date===start).current,false);
  const changedPeer=[1,2,3].flatMap(page=>rosterPeriod(users[0].id,start,monthlyEnd,page).items).find(x=>x.owner.name==='Synthetic User31');
  assert.equal(changedPeer.entries.length,13);
  assert.ok(!board(users[0].id).board.some(x=>x.owner.name==='Synthetic User31'));
  assert.equal(board(changed.id).mine[0].stale,true);
  db.prepare('UPDATE personal_shifts SET paid_minutes=445 WHERE id=?').run(privateShift);
  assert.ok(rosterState(changed.id).mine.every(s=>s.current));
  assert.ok(board(users[0].id).board.some(x=>x.owner.name==='Synthetic User31'));
  // An old consent version must not be visible, even without a purge hook.
  const consentEvent=db.prepare('SELECT id FROM shift_swap_consents WHERE user_id=? ORDER BY id DESC LIMIT 1').get(changed.id).id;
  db.prepare("UPDATE shift_swap_consents SET policy_hash='obsolete-test-policy' WHERE id=?").run(consentEvent);
  assert.ok(!board(users[0].id).board.some(x=>x.owner.name==='Synthetic User31'));
  assert.ok(![1,2,3].flatMap(page=>rosterPeriod(users[0].id,start,monthlyEnd,page).items).some(x=>x.owner.name==='Synthetic User31'));
  db.prepare('UPDATE shift_swap_consents SET policy_hash=? WHERE id=?').run(swapPolicyHash,consentEvent);
  assert.ok(board(users[0].id).board.some(x=>x.owner.name==='Synthetic User31'));
  // Consent revoked between requests is immediately effective in all views.
  const revoked=users[30];recordRosterConsent(revoked.id,'revoke',rosterPolicy.version,rosterPolicyHash);
  const remaining=[1,2,3].flatMap(page=>rosterPeriod(users[0].id,start,monthlyEnd,page).items);
  assert.equal(remaining.length,58);assert.ok(remaining.every(x=>x.owner.name!=='Synthetic User30'));
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_roster WHERE user_id=?').get(revoked.id).n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_roster').get().n,1386);
  assert.ok(board(users[0].id).board.some(x=>x.owner.name==='Synthetic User30'),'Roster revocation alone must not revoke the board consent');
 }finally{await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
});
