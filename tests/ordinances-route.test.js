import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import bcrypt from 'bcryptjs';
import db from '../src/config/database.js';
import app from '../src/app.js';
test('beta ordinanze: direct authenticated route, no exposure in dashboard',async()=>{
 const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  for(const path of ['/ordinanze','/ordinanze/']){
   const r=await fetch(base+path,{headers:{Accept:'text/html'},redirect:'manual'});
   assert.equal(r.status,302);assert.equal(r.headers.get('location'),'/login.html');
  }
  assert.equal((await fetch(base+'/api/ordinances')).status,401);
  assert.equal((await fetch(base+'/api/ordinances?view=search&query=ACTV')).status,401);
  assert.equal((await fetch(base+'/js/ordinances-page.js')).status,401);
  db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,professional_role,verified,approved_at) VALUES('ORDTEST','Prova','Ordinanze','ordtest@example.invalid',?,'captain',1,CURRENT_TIMESTAMP)").run(bcrypt.hashSync('RevisionTest!8',4));
  const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({matricola:'ORDTEST',password:'RevisionTest!8'})});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const r=await fetch(base+'/ordinanze',{headers:{Cookie:cookie,Accept:'text/html'}});
  assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
  assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');
  const html=await r.text();assert.match(html,/id="ordinances-period"/);assert.match(html,/ordinances-page\.js/);
  assert.equal((await fetch(base+'/api/ordinances',{headers:{Cookie:cookie}})).status,403);
  assert.equal((await fetch(base+'/api/ordinances?view=search&query=ACTV',{headers:{Cookie:cookie}})).status,403);
  const home=await (await fetch(base+'/',{headers:{Cookie:cookie,Accept:'text/html'}})).text();
  assert.doesNotMatch(home,/data-open-view="ordinanze"|href="\/ordinanze"|ordinances-page\.js/);
  const preferences=readFileSync('public/js/preferences-ui.js','utf8');
  assert.doesNotMatch(preferences,/['"]ordinanze['"]/);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
});
