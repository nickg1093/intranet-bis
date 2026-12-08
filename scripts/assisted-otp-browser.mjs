// Real browser against a separate, loopback-only SQLite fixture; no real OTP/email.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
const root='http://127.0.0.1:3136',out='work/assisted-otp-browser';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.REVIEW_BROWSER_CHANNEL||'chrome'});
const contexts=[],results=[];
async function setup(width,theme,zoom,account){
 const c=await browser.newContext({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,colorScheme:theme,serviceWorkers:'block'});contexts.push(c);
 await c.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===root?r.continue():r.abort());
 await c.route('**/api/auth/reminders',r=>r.fulfill({json:{access:{hidden:true},discussion:{hidden:true}}}));
 if(account)assert.equal((await c.request.post(root+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}})).status(),200);
 const p=await c.newPage();p.setDefaultTimeout(20000);
 await p.goto(root+(account?'/':'/login.html'));
 if(account)await p.waitForFunction(a=>document.getElementById('prof-mat')?.textContent===a,account);
 await p.evaluate(({theme,zoom})=>{document.documentElement.dataset.theme=theme;document.documentElement.style.fontSize=zoom+'%';},{theme,zoom});
 return {c,p};
}
async function geometry(p,selector,label){
 const loc=p.locator(selector);await loc.waitFor();await loc.scrollIntoViewIfNeeded();
 const g=await loc.evaluate(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,viewport:innerWidth,client:n.clientWidth,scroll:n.scrollWidth,doc:document.documentElement.scrollWidth};});
 assert.ok(g.left>=-1&&g.right<=g.viewport+1&&g.scroll<=g.client+2&&g.doc<=g.viewport+2,label+' overflow '+JSON.stringify(g));
 results.push({label,geometry:g,passed:true});
 await p.screenshot({path:out+'/'+label+'.png',fullPage:false});
}
async function adminPanel(p){
 await p.bringToFront();
 if(!await p.locator('#btn-admin').isVisible())await p.locator('#nav-more summary').click();
 await p.locator('#btn-admin').click();await p.locator('#modal-admin').waitFor();
 await p.locator('#ui-loading').waitFor({state:'hidden'});
 if(!await p.locator('.admin-service-tools').evaluate(n=>n.open))await p.locator('.admin-service-tools > summary').click();
 if(!await p.locator('#admin-otp-tools').evaluate(n=>n.open))await p.locator('#admin-otp-tools > summary').click();
}
async function issue(p,ref,label){
 await p.bringToFront();await p.locator('#admin-otp-reference').fill(ref);
 await p.locator('#admin-otp-inspect').click();await p.locator('#admin-otp-issue').waitFor();
 await geometry(p,'#admin-otp-tools',label+'-inspection');
 await p.locator('#admin-otp-issue').click();
 await p.locator('.ui-confirm').getByRole('button',{name:'Annulla',exact:true}).click();
 assert.equal(await p.locator('#admin-otp-code').isVisible(),false);
 await p.locator('#admin-otp-issue').click();
 await p.locator('.ui-confirm').getByRole('button',{name:'Genera codice',exact:true}).waitFor();
 await p.screenshot({path:out+'/'+label+'-confirm.png'});
 await p.locator('.ui-confirm').getByRole('button',{name:'Genera codice',exact:true}).click();
 await p.locator('#admin-otp-code').waitFor();
 const code=(await p.locator('#admin-otp-code').textContent()).match(/\b\d{6}\b/)?.[0];assert.ok(code);
 await geometry(p,'#admin-otp-tools',label+'-issued');
 return code;
}
try{
 const {c:guest,p:login}=await setup(390,'dark',100);
 await login.locator('#show-register').click();
 for(const [id,value] of [['reg-matricola','NEWQA142'],['reg-nome','Collega'],['reg-cognome','Verifica'],['reg-email','newqa142@example.invalid'],['reg-password','NewPassword!8']])await login.locator('#'+id).fill(value);
 await login.locator('#reg-privacy-ack').check();
 const response=login.waitForResponse(r=>r.url().endsWith('/api/auth/register')&&r.request().method()==='POST');
 await login.locator('#form-register [type=submit]').click();
 const register=await (await response).json();assert.equal(register.delivered,false);assert.match(register.reference,/^[A-F0-9]{24}$/);
 await login.locator('#form-otp').waitFor();await login.locator('#register-assistance[open]').waitFor();
 assert.equal(await login.locator('#register-otp-reference').inputValue(),register.reference);
 assert.match(await login.locator('#auth-error').textContent(),/non confermato/);
 await geometry(login,'#form-otp','390-dark-100-registration');
 await login.setViewportSize({width:320,height:844});
 await login.evaluate(()=>document.documentElement.style.fontSize='200%');
 await geometry(login,'#form-otp','320-dark-200-registration');
 const {c:admin,p:a}=await setup(390,'dark',100,'DEMO');
 await adminPanel(a);
 assert.equal((await guest.request.post(root+'/api/admin/assisted-otp/inspect',{data:{reference:register.reference}})).status(),401);
 const {c:member,p:m}=await setup(390,'dark',100,'DEMO2');
 assert.equal((await member.request.post(root+'/api/admin/assisted-otp/issue',{data:{reference:register.reference,confirmed:true}})).status(),403);
 const list=await (await admin.request.get(root+'/api/admin/registration-attempts')).json();
 const row=list.find(r=>r.matricola==='NEWQA142');assert.ok(row);assert.equal(row.delivery,'unconfirmed');assert.ok(!('code' in row)&&!('payload' in row)&&!('reference_hash' in row));
 assert.equal((await admin.request.post(root+'/api/admin/registration-attempts/'+row.id+'/assist',{data:{reference:'0'.repeat(24),confirmed:true}})).status(),404);
 await a.locator('#admin-tab-verify').click();
 await a.locator('#admin-users .admin-user').filter({hasText:'NEWQA142'}).getByRole('button',{name:'Gestisci'}).click();
 await a.locator('#registration-attempt-dialog[open]').waitFor();
 await a.locator('#registration-attempt-email').fill('correctqa142@example.invalid');
 await a.locator('#registration-attempt-reference').fill(register.reference);
 await geometry(a,'#registration-attempt-dialog','390-dark-100-registration-admin');
 await a.locator('#registration-attempt-resend').click();
 await a.locator('.ui-confirm').getByRole('button',{name:'Reinvia codice',exact:true}).click();
 await a.locator('#registration-attempt-status').filter({hasText:'Invio email non confermato'}).waitFor();
 assert.equal(await a.locator('#registration-attempt-email').inputValue(),'correctqa142@example.invalid');
 await a.locator('#registration-attempt-assist').click();
 await a.locator('.ui-confirm').getByRole('button',{name:'Genera codice',exact:true}).click();
 await a.locator('#registration-attempt-code').waitFor();
 const code=(await a.locator('#registration-attempt-code').textContent()).match(/\b\d{6}\b/)?.[0];assert.ok(code);
 await a.locator('#registration-attempt-dialog').getByRole('button',{name:'Chiudi',exact:true}).click();
 assert.equal((await admin.request.post(root+'/api/admin/assisted-otp/issue',{data:{reference:register.reference,confirmed:true}})).status(),404);
 await login.bringToFront();await login.locator('#otp-code').fill(code);
 await login.locator('#form-otp [type=submit]').click();await login.locator('#form-login').waitFor();
 const pending=await guest.request.post(root+'/api/auth/login',{data:{matricola:'NEWQA142',password:'NewPassword!8'}});
 assert.equal(pending.status(),403);assert.equal((await pending.json()).code,'PENDING_APPROVAL');
 assert.ok(!(await (await admin.request.get(root+'/api/admin/registration-attempts')).json()).some(x=>x.matricola==='NEWQA142'));
 assert.equal((await guest.request.post(root+'/api/auth/verify-otp',{data:{email:'newqa142@example.invalid',code}})).status(),400);
 await m.bringToFront();
 if(!await m.locator('#btn-profile').isVisible())await m.locator('#nav-more summary').click();
 await m.locator('#btn-profile').click();await m.locator('#modal-profile').waitFor();
 await m.locator('#prof-email').fill('changedqa142@example.invalid');await m.locator('#prof-pass').fill('ChangedPassword!8');
 const profileResponse=m.waitForResponse(r=>r.url().endsWith('/api/auth/request-update-otp')&&r.request().method()==='POST');
 await m.locator('#btn-req-otp-prof').click();
 const profile=await (await profileResponse).json();assert.equal(profile.delivered,false);
 await m.locator('#profile-assistance[open]').waitFor();assert.equal(await m.locator('#profile-otp-reference').inputValue(),profile.reference);
 await geometry(m,'#profile-assistance','390-dark-100-profile');
 const desktop=await setup(1280,'light',100,'QA01');await adminPanel(desktop.p);
 const profileCode=await issue(desktop.p,profile.reference,'1280-light-100-admin-profile');
 await m.bringToFront();await m.locator('#prof-otp').fill(profileCode);
 await m.locator('#form-update-profile [type=submit]').click();await m.locator('.ui-confirm').getByRole('button',{name:'Salva profilo',exact:true}).click();
 await m.locator('#modal-profile').waitFor({state:'hidden'});
 assert.equal((await guest.request.post(root+'/api/auth/login',{data:{matricola:'DEMO2',password:'DemoPassword!8'}})).status(),401);
 const changed=await guest.request.post(root+'/api/auth/login',{data:{matricola:'DEMO2',password:'ChangedPassword!8'}});
 assert.equal(changed.status(),200);assert.equal((await changed.json()).user.email,'changedqa142@example.invalid');
 const abandoned=await guest.request.post(root+'/api/auth/register',{data:{matricola:'DELETEQA142',nome:'Collega',cognome:'Prova',email:'deleteqa142@example.invalid',password:'NewPassword!8',privacy_ack:true}});assert.equal(abandoned.status(),200);
 const abandonedRow=(await (await admin.request.get(root+'/api/admin/registration-attempts')).json()).find(x=>x.matricola==='DELETEQA142');assert.ok(abandonedRow);
 assert.equal((await member.request.delete(root+'/api/admin/registration-attempts/'+abandonedRow.id)).status(),403);
 assert.equal((await admin.request.delete(root+'/api/admin/registration-attempts/'+abandonedRow.id)).status(),200);
 assert.equal((await admin.request.post(root+'/api/admin/registration-attempts/'+abandonedRow.id+'/resend',{data:{reference:(await abandoned.json()).reference,confirmed:true}})).status(),409);
 const history=await desktop.c.request.get(root+'/api/admin/assisted-otp/history');assert.equal(history.status(),200);
 const rows=await history.json();assert.equal(rows.filter(r=>r.completed_at&&['DEMO2','NEWQA142'].includes(r.target_matricola)).length,2);
 assert.ok(rows.every(r=>!('code' in r)&&!('reference_hash' in r)&&!('password' in r)));
 await desktop.p.bringToFront();await desktop.p.locator('#admin-otp-history > summary').click();
 await desktop.p.locator('#admin-otp-history-list li').first().waitFor();
 await geometry(desktop.p,'#admin-otp-history','1280-light-100-history');
 const narrow=await setup(320,'dark',200,'QA02');await adminPanel(narrow.p);
 await geometry(narrow.p,'#admin-otp-tools','320-dark-200-admin');
 // Verify standard email path without contacting an actual provider.
 const ordinary=await browser.newContext();contexts.push(ordinary);
 const sent=await ordinary.request.post(root+'/api/auth/register',{data:{matricola:'MAILOK142',nome:'Collega',cognome:'Email',email:'mailokqa142@example.invalid',password:'NewPassword!8',privacy_ack:true}});
 assert.equal(sent.status(),200);assert.equal((await sent.json()).delivered,true);
 const normalCode=(await (await ordinary.request.get(root+'/__qa/otp/delivered')).json()).code;
 assert.equal((await ordinary.request.post(root+'/api/auth/verify-otp',{data:{email:'mailokqa142@example.invalid',code:normalCode}})).status(),200);
 results.push({label:'assisted and normal registration, assisted profile, role denial, one-time consumption, pending approval, audit',passed:true});
 console.log('Assisted OTP browser: '+results.length+' checks passed.');
}finally{
 await writeFile(out+'/results.json',JSON.stringify(results,null,2));
 await Promise.all(contexts.map(c=>c.close().catch(()=>{})));await browser.close();
}
