// Real browser checks on disposable data only. No connection to the deployed app.
import assert from 'node:assert/strict';
import { mkdir,rm,mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import {randomUUID} from 'node:crypto';
import { chromium } from 'playwright';
import bcrypt from 'bcryptjs';
const date=new Date('2026-12-04T10:00:00Z').valueOf();
// Freeze civil fixture dates, not the wall clock used by Express cookie expiry and JWTs.
const NativeDate=Date;globalThis.Date=class extends NativeDate{constructor(...a){super(...(a.length?a:[date]));}static now(){return NativeDate.now();}};
const dir=await mkdtemp(path.join(os.tmpdir(),'swap-browser-'));
process.env.DB_PATH=path.join(dir,'test.db');process.env.NODE_ENV='test';process.env.SWAP_TEST_VACATION_PERIODS='1';process.env.GITHUB_TOKEN='';process.env.GITHUB_DATA_REPO='';
const {default:db}=await import('../src/config/database.js');
const {default:app}=await import('../src/app.js');
const {policies,policyHash}=await import('../src/services/privacy.js');
const {swapPolicy,swapPolicyHash,recordSwapConsent,contactPolicy,contactPolicyHash,recordContactConsent,rosterPolicy,rosterPolicyHash}=await import('../src/services/shift-swaps-privacy.service.js');
const insert=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,group_name) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,'captain','Test')");
const u=insert.run('SWBROWSER','Utente','Test','swap-browser@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
const other=insert.run('SWOTHER','Collega','Test','swap-other@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
for(const id of [u,other]){
 db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
 recordSwapConsent(id,'accept',swapPolicy.version,swapPolicyHash);
}
const {rosterChoice}=await import('../src/services/shift-swaps.service.js');
for(const id of [u,other])recordContactConsent(id,'accept',contactPolicy.version,contactPolicyHash);
const insertShift=db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note) VALUES(?,?,?,?,?,?,?,?)");
insertShift.run(u,'2026-12-08','LAA1','work','06:15','12:45',390,'Nota privata da non mostrare');
insertShift.run(u,'2026-12-11','LAA2','work','10:15','18:10',445,'');
insertShift.run(other,'2026-12-08','LAA2','work','10:15','18:10',445,'');
insertShift.run(other,'2026-12-11','LAA1','work','06:00','12:30',390,'Nota collega privata');
insertShift.run(other,'2026-12-12','Riposo compensativo','comp_rest','00:00','00:00',0,'Nota compensativo privata');
insertShift.run(other,'2026-12-13','Malattia','sickness','00:00','00:00',0,'Nota assenza privata');
insertShift.run(u,'2026-12-14','Ferie','vacation','00:00','00:00',0,'');
insertShift.run(u,'2026-12-15','Ferie','vacation','00:00','00:00',0,'');
insertShift.run(u,'2026-12-19','Riposo compensativo','comp_rest','00:00','00:00',0,'');
insertShift.run(u,'2026-12-20','Riposo','rest','00:00','00:00',0,'');
insertShift.run(u,'2026-12-17','CODICE PRIVATO XYZ','work','06:30','14:00',450,'Nota privata fuori catalogo');
insertShift.run(u,'2027-01-08','LAA3','work','18:00','00:20',380,'');
for(const id of [u,other])rosterChoice(id,{choice:'accept',version:rosterPolicy.version,hash:rosterPolicyHash});
const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.SWAP_BROWSER_CHANNEL?{channel:process.env.SWAP_BROWSER_CHANNEL}:{})});
const output=path.resolve('work/shift-swaps-browser');await mkdir(output,{recursive:true});
async function mockShell(context){await context.route('**/api/**',async route=>{const pathname=new URL(route.request().url()).pathname;if(pathname==='/api/auth/reminders')return route.fulfill({json:{access:{hidden:true},discussion:{hidden:true}}});if(pathname.startsWith('/api/auth/')||pathname.startsWith('/api/privacy')||pathname.startsWith('/api/preferences')||pathname.startsWith('/api/shift-swaps')||pathname.startsWith('/api/shifts')||pathname.startsWith('/api/notifications'))return route.continue();return route.fulfill({status:503,json:{error:'Synthetic operational feed disabled'}});});}
async function refreshFromFocus(page){
 await page.bringToFront();
 await page.evaluate(()=>{const active=document.activeElement;if(active instanceof HTMLElement)active.blur();window.dispatchEvent(new Event('focus'));});
}

const {writeFile}=await import('node:fs/promises');
const captures=[],checks=[],errors=[];
const theme='light';
function makeUser(mat,nome,cognome){
 const id=insert.run(mat,nome,cognome,mat.toLowerCase()+'@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
 db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
 recordSwapConsent(id,'accept',swapPolicy.version,swapPolicyHash);recordContactConsent(id,'accept',contactPolicy.version,contactPolicyHash);
 return id;
}
function share(id){rosterChoice(id,{choice:'accept',version:rosterPolicy.version,hash:rosterPolicyHash});}
function seed(id,d,code,kind='work'){const times={LAA1:['06:15','12:45',390],LAA2:['10:15','18:10',445]};const [s,e,m]=kind==='work'?times[code]:['00:00','00:00',0];insertShift.run(id,d,code,kind,s,e,m,'');}
async function session(mat){
 const c=await browser.newContext({viewport:{width:430,height:1000},deviceScaleFactor:1,colorScheme:theme,isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await c.addInitScript(date=>{const Native=Date;globalThis.Date=class extends Native{constructor(...a){super(...(a.length?a:[date]));}static now(){return date;}};localStorage.removeItem('intranet.theme');},date);
 await mockShell(c);assert.equal((await c.request.post(base+'/api/auth/login',{data:{matricola:mat,password:'Password!8'}})).status(),200);
 const me=await (await c.request.get(base+'/api/auth/me')).json();assert.equal((await c.request.put(base+'/api/preferences/theme',{data:{account_id:me.id,theme}})).status(),200);
 const p=await c.newPage();p.mat=mat;p.setDefaultTimeout(15000);await p.goto(base+'/cambi');await p.locator('#swap-main').waitFor();
 return {c,p};
}
async function shot(p,n,selectors=[],full=false){
 await p.locator('#ui-loading').waitFor({state:'hidden',timeout:15000}).catch(()=>{});await p.waitForTimeout(200);
 const points=[];for(const selector of selectors){const e=p.locator(selector).first();if(await e.isVisible().catch(()=>false)){const r=await e.boundingBox(),s=await p.evaluate(()=>({x:scrollX,y:scrollY}));if(r)points.push({selector,x:r.x+(full?s.x:0),y:r.y+(full?s.y:0),width:r.width,height:r.height,text:(await e.innerText().catch(()=>'' )).slice(0,200)});}}
 await p.screenshot({path:path.join(output,n+'.png'),fullPage:full,animations:'disabled'});captures.push({file:n+'.png',points,theme,account:p.mat,full});
}
async function viewMine(p,tab){await p.goto(base+'/cambi');await p.locator('#swap-main').waitFor();await p.locator('#swap-tab-mine').click();if(tab)await p.locator('[data-practice='+tab+']').click();}
async function choose(p,index,side,d){const field=p.locator('[data-pair-index="'+index+'"] .swap-bundle-field').nth(side);await field.locator('.swap-bundle-choice').click();await p.locator('.swap-sheet-overlay .swap-bundle-choices button').filter({hasText:d}).click();}
async function submit(p,prefix){const entry=p.locator('#swap-bundle-panel');await entry.getByRole('button',{name:'Verifica proposta',exact:true}).scrollIntoViewIfNeeded();await shot(p,prefix+'-editor',['#swap-bundle-panel button:has-text("Verifica proposta")'],true);await entry.getByRole('button',{name:'Verifica proposta',exact:true}).click();await p.locator('#swap-review-modal').waitFor();await shot(p,prefix+'-review',['#swap-review-confirm']);await p.locator('#swap-review-confirm').click();await p.locator('#swap-editor').waitFor({state:'hidden'});}
async function calendar(p,n){await p.goto(base+'/?view=turni');await p.locator('#shift-calendar [data-date="2026-12-08"]').waitFor();await shot(p,n,[],true);}
async function conclude(sender,receiver,prefix,actorId,peerId){
 const s=sender.p,r=receiver.p;
 await viewMine(r,'todo');const card=r.locator('#swap-recent-list .swap-bundle-card[data-proposal-id]').first();await card.waitFor();
 const id=await card.getAttribute('data-proposal-id');
 await shot(r,prefix+'-ricevuta',['#swap-recent-list button:has-text("Controlla e accetta")'],true);
 await card.getByRole('button',{name:'Controlla e accetta',exact:true}).click();await r.locator('#swap-review-modal').waitFor();await shot(r,prefix+'-accetta',['#swap-review-confirm']);
 await r.locator('#swap-review-confirm').click();await r.locator('#swap-review-modal').waitFor({state:'hidden'});
 await viewMine(s,'active');const own=s.locator('[data-proposal-id="'+id+'"]');await own.waitFor();
 await shot(s,prefix+'-accordo',['[data-proposal-id="'+id+'"] button:has-text("Prepara email")'],true);
 await own.getByRole('button',{name:'Prepara email',exact:true}).click();await s.locator('#swap-review-modal').waitFor();await shot(s,prefix+'-email',['#swap-review-mail-link']);
 // Only the disposable fixture: never open mailto or send any email.
 await s.locator('#swap-review-cancel').click();
 await own.getByRole('button',{name:'Ho inviato l’email e confermo il cambio',exact:true}).click();await s.locator('#swap-review-modal').waitFor();
 await s.locator('#swap-review-confirm').scrollIntoViewIfNeeded();await shot(s,prefix+'-finale',['#swap-review-confirm']);await s.locator('#swap-review-confirm').click();await s.locator('#swap-review-modal').waitFor({state:'hidden'});
 await viewMine(s,'closed');await s.locator('[data-proposal-id="'+id+'"]').getByText('Calendari aggiornati',{exact:true}).waitFor();await shot(s,prefix+'-concluso',['[data-proposal-id="'+id+'"]'],true);
 assert.equal(db.prepare('SELECT status FROM shift_swap_threads WHERE id=?').get(id).status,'completed');
 await calendar(s,prefix+'-calendario-mittente');await calendar(r,prefix+'-calendario-collega');
 const rows=db.prepare('SELECT user_id,shift_date,code,kind,paid_minutes FROM personal_shifts WHERE user_id IN (?,?) ORDER BY user_id,shift_date').all(actorId,peerId);
 await writeFile(path.join(output,prefix+'-risultato.json'),JSON.stringify({id,rows,mail:'Simulated confirmation; no email sent'},null,2));
}
async function run(label,fn){try{await fn();checks.push({label,pass:true});}catch(e){errors.push({label,error:String(e),stack:e.stack});console.error(label,e);}}
try{
 await run('bacheca',async()=>{
  const aa=makeUser('DOCBOARD','Mario','Dimostrazione'),bb=makeUser('DOCBOARD2','Luca','Dimostrazione');
  seed(aa,'2026-12-08','LAA1');seed(bb,'2026-12-08','LAA2');share(aa);share(bb);
  const a=await session('DOCBOARD'),b=await session('DOCBOARD2');try{
   await a.p.locator('#swap-new').click();await shot(a.p,'B01-ingresso',['#swap-bundle-panel button:has-text("Offri un turno")']);
   await a.p.locator('#swap-bundle-panel').getByRole('button',{name:/Offri un turno/}).click();await a.p.locator('#swap-load-calendar').click();
   await a.p.locator('#swap-calendar-items button').filter({hasText:'08/12/2026'}).click();await shot(a.p,'B02-offerta',['#swap-submit'],true);
   await a.p.locator('#swap-submit').click();await a.p.locator('#swap-review-modal').waitFor();await shot(a.p,'B03-verifica',['#swap-review-confirm']);await a.p.locator('#swap-review-confirm').click();await a.p.locator('#swap-editor').waitFor({state:'hidden'});
   await shot(a.p,'B04-pubblicata',[],true);
   await b.p.reload();await b.p.locator('#swap-main').waitFor();await b.p.locator('#swap-tab-board').click();const offer=b.p.locator('#swap-recent-list .swap-item').filter({hasText:'Mario Dimostrazione'}).first();await offer.waitFor();
   await shot(b.p,'B05-bacheca',['#swap-recent-list button:has-text("Proponi cambio")'],true);await offer.getByRole('button',{name:'Proponi cambio',exact:true}).click();
   await b.p.locator('[data-pair-index="0"]').waitFor();await submit(b.p,'B06');
   // The offer owner is the email sender after accepting the response.
   await viewMine(a.p,'todo');const card=a.p.locator('#swap-recent-list .swap-bundle-card[data-proposal-id]').first();await card.waitFor();
   const id=await card.getAttribute('data-proposal-id');await shot(a.p,'B07-risposta',['#swap-recent-list button:has-text("Controlla e accetta")'],true);
   await card.getByRole('button',{name:'Controlla e accetta',exact:true}).click();await a.p.locator('#swap-review-modal').waitFor();await shot(a.p,'B08-accetta',['#swap-review-confirm']);await a.p.locator('#swap-review-confirm').click();await a.p.locator('#swap-review-modal').waitFor({state:'hidden'});
   await viewMine(a.p,'active');const own=a.p.locator('[data-proposal-id="'+id+'"]');await own.getByRole('button',{name:'Prepara email',exact:true}).click();await a.p.locator('#swap-review-modal').waitFor();await shot(a.p,'B09-email',['#swap-review-mail-link']);await a.p.locator('#swap-review-cancel').click();
   await own.getByRole('button',{name:'Ho inviato l’email e confermo il cambio',exact:true}).click();await a.p.locator('#swap-review-modal').waitFor();await a.p.locator('#swap-review-confirm').scrollIntoViewIfNeeded();await shot(a.p,'B10-finale',['#swap-review-confirm']);await a.p.locator('#swap-review-confirm').click();await a.p.locator('#swap-review-modal').waitFor({state:'hidden'});
   await viewMine(a.p,'closed');await a.p.locator('[data-proposal-id="'+id+'"]').getByText('Calendari aggiornati',{exact:true}).waitFor();await shot(a.p,'B11-concluso',[],true);await calendar(a.p,'B12-calendario-mittente');await calendar(b.p,'B13-calendario-collega');assert.equal(db.prepare("SELECT code FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-08'").get(aa).code,'LAA2');
  }finally{await a.c.close();await b.c.close();}
 });
 await run('prospetto-multi',async()=>{
  const aa=makeUser('DOCROSTER','Andrea','Dimostrazione'),bb=makeUser('DOCROSTER2','Paolo','Dimostrazione');for(const d of ['2026-12-08','2026-12-11']){seed(aa,d,d.endsWith('08')?'LAA1':'LAA2');seed(bb,d,d.endsWith('08')?'LAA2':'LAA1');}share(aa);share(bb);
  const a=await session('DOCROSTER'),b=await session('DOCROSTER2');try{
   await a.p.locator('#swap-tab-roster').click();await a.p.locator('[data-roster-mode=week]').click();await a.p.locator('#swap-roster-period-open').click();await a.p.locator('#swap-roster-date').fill('08/12/2026');await a.p.locator('#swap-roster-date').dispatchEvent('change');await a.p.locator('.swap-sheet-footer').getByRole('button',{name:'Chiudi',exact:true}).click();await a.p.locator('.swap-roster-table').waitFor();
   const peer=a.p.locator('.swap-roster-peer').filter({hasText:'Paolo Dimostrazione'});await peer.scrollIntoViewIfNeeded();await shot(a.p,'P01-prospetto',['.swap-roster-peer:has-text("Paolo Dimostrazione")'],true);await peer.click();
   await a.p.locator('[data-pair-index="0"]').waitFor();await choose(a.p,0,0,'08/12/2026');await shot(a.p,'P02-primo',['#swap-bundle-panel button:has-text("Aggiungi un altro turno")'],true);
   await a.p.locator('#swap-bundle-panel').getByRole('button',{name:'Aggiungi un altro turno',exact:true}).click();await choose(a.p,1,0,'11/12/2026');await submit(a.p,'P03');await conclude(a,b,'P04',aa,bb);
   assert.equal(db.prepare("SELECT code FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-08'").get(aa).code,'LAA2');
  }finally{await a.c.close();await b.c.close();}
 });
 await run('diretto-due-giornate',async()=>{
  const aa=makeUser('DOCDIRECT','Alessandro','Dimostrazione'),bb=makeUser('DOCDIRECT2','Giovanni','Dimostrazione');
  seed(aa,'2026-12-09','Riposo','rest');seed(aa,'2026-12-12','LAA2');seed(bb,'2026-12-09','LAA1');seed(bb,'2026-12-12','Riposo compensativo','comp_rest');share(aa);share(bb);
  const a=await session('DOCDIRECT'),b=await session('DOCDIRECT2');try{
   await a.p.goto(base+'/?view=turni');await a.p.locator('#shift-calendar [data-date="2026-12-09"] .shift-chip').click();await shot(a.p,'D01-riposo',['#shift-preview-swap-start']);await a.p.locator('#shift-preview-swap-start').click();
   await a.p.locator('#swap-bundle-panel').getByRole('button',{name:/Proponi a un collega/}).click();await a.p.locator('#swap-bundle-panel').getByRole('button',{name:'Giovanni Dimostrazione',exact:true}).waitFor();await shot(a.p,'D02-collega',['#swap-bundle-panel button:has-text("Giovanni Dimostrazione")']);await a.p.locator('#swap-bundle-panel').getByRole('button',{name:'Giovanni Dimostrazione',exact:true}).click();
   const pair=a.p.locator('[data-pair-index="0"]');await pair.waitFor();assert.equal(await pair.locator('[data-date-mode=two]').getAttribute('aria-pressed'),'true');await shot(a.p,'D03-date-prima',[],true);
   const fields=pair.locator('.swap-bundle-choice');await fields.nth(1).click();await a.p.locator('.swap-sheet-overlay .swap-bundle-choices button').filter({hasText:'12/12/2026'}).click();
   await submit(a.p,'D04');await conclude(a,b,'D05',aa,bb);
   assert.equal(db.prepare("SELECT kind FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-12'").get(aa).kind,'rest');assert.equal(db.prepare("SELECT kind FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-09'").get(bb).kind,'comp_rest');
  }finally{await a.c.close();await b.c.close();}
 });
}finally{await writeFile(path.join(output,'documentation-swap-results.json'),JSON.stringify({reference:'85f223db2bb1c508d35b8ad063778f90807f8f30',captures,checks,errors},null,2));await browser.close();await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
if(errors.length)process.exitCode=1;
