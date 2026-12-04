import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { todayRome } from '../src/services/shift-matching.service.js';
import { addDays } from '../src/services/shift-math.js';
test('BETA isolata: autenticazione, consenso, idempotenza, ACL, accordo, esiti e revoca',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'swaps-test-'));
 process.env.DB_PATH=path.join(dir,'test.db');process.env.NODE_ENV='test';process.env.GITHUB_TOKEN='';process.env.GITHUB_DATA_REPO='';
 const {default:db}=await import('../src/config/database.js');
 const {default:app}=await import('../src/app.js');
 const {swapPolicy,swapPolicyHash}=await import('../src/services/shift-swaps-privacy.service.js');
 const insert=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,group_name) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,?,?)");
 for(const [i,role,group] of [['A','captain','G'],['B','captain','G'],['C','sailor','G'],['D','captain','G']])insert.run('SW'+i,'Test',i,'swap'+i+'@example.invalid',bcrypt.hashSync('Password!8',4),role,group);
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,p='/api/shift-swaps',cookies={};
 const call=(who,url,method='GET',body,headers={})=>fetch(base+url,{method,redirect:'manual',headers:{'Content-Type':'application/json',Cookie:cookies[who]||'',...headers},body:body===undefined?undefined:JSON.stringify(body)});
 const consent=(who,choice)=>call(who,p+'/consent','PUT',{choice,version:swapPolicy.version,hash:swapPolicyHash});
 try{
  assert.equal((await call('', '/cambi','GET',undefined,{Accept:'text/html'})).status,302);
  assert.equal((await call('',p)).status,401);
  for(const who of ['A','B','C','D']){
   const login=await call(who,'/api/auth/login','POST',{matricola:'SW'+who,password:'Password!8'});assert.equal(login.status,200);cookies[who]=login.headers.get('set-cookie').split(';')[0];
  }
  assert.equal((await call('A','/cambi')).status,200);assert.equal((await call('A',p)).status,403);
  const home=await (await call('A','/')).text();assert.doesNotMatch(home,/shift-swaps|\/cambi/);
  const login=await readFile(new URL('../public/login.html',import.meta.url),'utf8');assert.doesNotMatch(login,/shift-swaps|\/cambi/);
  for(const who of ['A','B','C','D'])assert.equal((await consent(who,'accept')).status,200);
  const today=todayRome(),offer={kind:'vacation',from:addDays(today,10),to:addDays(today,13)},other={kind:'vacation',from:addDays(today,20),to:addDays(today,23)};
  const rid=randomUUID(),pid=randomUUID(),body={id:rid,offer,wanted:{mode:'open'}};
  assert.equal((await call('A',p+'/requests','POST',body)).status,200);assert.equal((await call('A',p+'/requests','POST',body)).status,200);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_requests').get().n,1);
  const visible=await (await call('B',p)).json();assert.equal(visible.board.length,1);assert.equal('source_json' in visible.board[0],false);assert.equal('email' in visible.board[0].owner,false);
  assert.equal((await (await call('C',p)).json()).board.length,0);
  assert.equal((await call('C',p+'/requests/'+rid+'/proposals','POST',{id:pid,offer:other})).status,404);
  assert.equal((await call('B',p+'/requests/'+rid+'/preview','POST',{offer:other})).status,200);
  assert.equal((await call('B',p+'/requests/'+rid+'/proposals','POST',{id:pid,offer:other})).status,200);
  assert.equal((await (await call('D',p)).json()).proposals.length,0);
  const action=(who,a)=>call(who,p+'/proposals/'+pid+'/action','POST',{action:a});
  assert.equal((await action('D','accept')).status,404);assert.equal((await action('B','accept')).status,403);
  assert.equal((await action('A','accept')).status,200);assert.equal((await action('A','accept')).status,200);
  assert.equal((await action('A','company_yes')).status,200);
  assert.equal((await (await call('A',p)).json()).proposals[0].status,'agreed');
  assert.equal((await action('B','company_yes')).status,200);
  assert.equal((await (await call('B',p)).json()).proposals[0].status,'approved');
  assert.equal((await call('A',p+'/proposals/'+pid+'/calendar','POST',{})).status,409);
  assert.equal((await consent('B','revoke')).status,200);assert.equal((await call('B',p)).status,403);
  assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_proposals').get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM privacy_erasure_jobs WHERE purpose='shift_swaps'").get().n,1);
  assert.equal((await (await call('A',p)).json()).proposals.length,0);
 }finally{await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
});
