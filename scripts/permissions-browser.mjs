import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const base='http://127.0.0.1:3135',out='work/permissions-browser',date='2026-12-06',machine='DIB0';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'}),checks=[],files=[];
const shot=async(p,n)=>{await p.screenshot({path:out+'/'+n+'.png'});files.push(n+'.png');};
async function session(account,width=390,theme='light',zoom=100){
 const c=await browser.newContext({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,colorScheme:theme,serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 assert.equal((await c.request.post(base+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}})).status(),200);
 const u=await (await c.request.get(base+'/api/auth/me')).json();
 assert.equal((await c.request.put(base+'/api/preferences/theme',{data:{account_id:u.id,theme}})).status(),200);
 const p=await c.newPage();p.setDefaultTimeout(20000);await p.goto(base+'/');
 await p.waitForFunction(a=>document.getElementById('prof-mat')?.textContent===a,account);await p.evaluate(z=>document.documentElement.style.fontSize=z+'%',zoom);
 return {c,p,u};
}
const loading=p=>p.locator('#ui-loading').waitFor({state:'hidden'});
async function choose(p,id,value){
 await p.locator('#'+id+'-trigger').click();const popup=p.locator('#'+id+'-choices');await popup.waitFor();
 await popup.locator('[data-value]').filter({hasText:value}).first().click();await popup.waitFor({state:'hidden'});await p.waitForFunction(()=>!history.state?.aliChoice);
}
async function adminPanel(p,u){
 const more=p.locator('#nav-more');if(!await more.evaluate(e=>e.open))await more.locator('summary').click();
 await p.locator('#btn-admin').click();await p.locator('#admin-users').waitFor();await loading(p);
 await p.locator('#admin-search').fill(u.matricola);
 await p.locator('[data-user-id="'+u.id+'"] .admin-permissions-open').click();
 await p.locator('#permission-dialog[open]').waitFor();await p.locator('[data-permission-id="assignments.change"]').waitFor();await loading(p);
}
const row=p=>p.locator('[data-permission-id="assignments.change"]');
async function rule(p,mode,reason,name){
 await row(p).getByRole('button',{name:/Modifica permesso/}).click();await choose(p,'permission-mode',mode);
 await p.locator('#permission-reason').fill(reason);await p.locator('#permission-preview').click();await p.locator('#permission-impact').waitFor();await loading(p);
 await shot(p,name+'-anteprima');await p.locator('#permission-save').click();await p.locator('#permission-status').filter({hasText:'Regola salvata'}).waitFor();await loading(p);
 await shot(p,name+'-salvata');
}
async function assignments(p){
 await p.locator('[data-open-view="orari"]').click();await loading(p);await p.locator('#schedule-tab-assignments').click();
 await p.locator('#machine-service-date').fill('06/12/2026');await p.locator('#machine-service-date').dispatchEvent('change');
 await p.locator('button[data-machine-plan="DIB0"]').waitFor();await loading(p);
}
const plan=(c)=>c.request.get(base+'/api/machine-boats/'+machine+'/plan?date='+date).then(r=>r.json());
async function prepare(p,boat,time){
 await p.locator('button[data-machine-plan="DIB0"]').click();await p.locator('#machine-time').waitFor();
 await p.locator('#machine-time').fill(time);await p.locator('#machine-time').dispatchEvent('change');
 await choose(p,'machine-boat',boat.nome);
 await p.locator('#machine-editor-submit').click();await p.locator('#machine-editor-confirm').waitFor();await loading(p);
}
try{
 const a=await session('DEMO'),m=await session('BOATREAD');
 const boats=await (await a.c.request.get(base+'/api/boats')).json(),A=boats[0],B=boats[1];assert.ok(B);
 const confirm=await a.c.request.post(base+'/api/machine-boats/confirm-operational',{data:{service_date:date,machine_code:machine}});assert.equal(confirm.status(),200,await confirm.text());
 const initial=await plan(a.c);const seed=await a.c.request.put(base+'/api/machine-boats/'+machine+'/plan',{data:{service_date:date,revision:initial.revision,operation:'add',start:{kind:'initial'},boat_id:A.id,confirmed:true}});assert.equal(seed.status(),200,await seed.text());
 await assignments(m.p);await m.p.locator('button[data-machine-plan="DIB0"]').click();await m.p.locator('#machine-editor-dialog[open]').waitFor();assert.equal(await m.p.locator('#machine-assignments-form').isVisible(),false);await m.p.keyboard.press('Escape');await m.p.locator('#machine-editor-dialog').waitFor({state:'hidden'});await shot(m.p,'01-prima-della-concessione');
 await adminPanel(a.p,m.u);assert.match(await row(a.p).innerText(),/Non consentito/);
 await rule(a.p,'Consenti','Concessione al marinaio di prova','02-concessione');
 // Lo stesso account resta autenticato. Una richiesta nuova alla lista applica la revisione.
 await m.p.locator('#machine-service-date').dispatchEvent('change');await m.p.locator('button[data-machine-plan="DIB0"]').filter({hasText:'Modifica'}).waitFor();
 assert.equal(await m.p.locator('#machine-copy-previous').isVisible(),false);assert.equal(await m.p.locator('#machine-operational-add').isVisible(),false);
 await prepare(m.p,B,'14:30');assert.equal(await m.p.locator('#machine-operation option').count(),1);assert.equal(await m.p.locator('#machine-anchor-kind option').count(),1);
 await shot(m.p,'03-cambio-delegato');await m.p.locator('#machine-editor-confirm').click();await m.p.locator('#machine-editor-dialog').waitFor({state:'hidden'});
 assert.ok((await plan(m.c)).bands.some(b=>b.from===52200&&b.boat_id===B.id));await shot(m.p,'04-cambio-salvato');
 const copy=await m.c.request.get(base+'/api/machine-boats/copy-previous?date='+date);assert.equal(copy.status(),403);
 assert.equal((await m.c.request.post(base+'/api/machine-boats/confirm-operational',{data:{service_date:date,machine_code:'DIB0'}})).status(),403);
 await prepare(m.p,A,'19:00');await shot(m.p,'05-anteprima-prima-revoca');
 await rule(a.p,'Nega','Revoca del cambio barca di prova','06-revoca');
 const revocation=m.p.waitForResponse(r=>r.url().endsWith('/api/machine-boats/DIB0/plan')&&r.request().method()==='PUT');
 await m.p.locator('#machine-editor-confirm').click();assert.equal((await revocation).status(),403);
 await m.p.locator('#machine-editor-dialog').waitFor({state:'hidden'});await m.p.locator('button[data-machine-plan="DIB0"]').filter({hasText:'Dettagli'}).waitFor();
 assert.ok(!(await plan(m.c)).bands.some(b=>b.from===68400));assert.equal((await m.c.request.get(base+'/api/auth/me')).status(),200);
 await shot(m.p,'07-revoca-sessione-attiva');
 await a.p.locator('#permission-history-open').click();await a.p.locator('#permission-history-list').getByText('Revoca del cambio barca di prova').waitFor();await shot(a.p,'08-registro');
 await a.p.locator('#permission-history-back').click();await row(a.p).waitFor();await rule(a.p,'Eredita','Ripristino regola iniziale','09-eredita');
 await a.p.keyboard.press('Escape');await a.p.locator('#permission-dialog').waitFor({state:'hidden'});
 assert.equal(await a.p.locator('[data-user-id="'+m.u.id+'"] .admin-permissions-open').evaluate(n=>n===document.activeElement),true);
 await a.p.locator('#admin-permission-profiles').click();await row(a.p).waitFor();
 await row(a.p).getByRole('button',{name:/Modifica permesso/}).click();await choose(a.p,'permission-mode','Consenti');
 await a.p.locator('#permission-reason').fill('Anteprima profilo senza salvataggio');await a.p.locator('#permission-preview').click();await a.p.locator('#permission-impact').waitFor();
 assert.match(await a.p.locator('#permission-impact-text').textContent(),/utenti cambiano accesso effettivo/);await shot(a.p,'10-anteprima-profilo');
 for(const [width,theme,zoom] of [[320,'dark',200],[1280,'light',100],[390,'dark',100]]){
  const z=await session('DEMO',width,theme,zoom);try{await adminPanel(z.p,m.u);
   const d=z.p.locator('#permission-dialog');const bounds=await d.evaluate(n=>({client:n.clientWidth,scroll:n.scrollWidth,width:innerWidth,rect:n.getBoundingClientRect().toJSON()}));assert.ok(bounds.scroll<=bounds.client+1&&bounds.rect.left>=-1&&bounds.rect.right<=bounds.width+1,JSON.stringify(bounds));
   await shot(z.p,'layout-'+width+'-'+theme+'-'+zoom);
   const trigger=z.p.locator('#permission-section-trigger');await trigger.scrollIntoViewIfNeeded();const before=await trigger.boundingBox();await trigger.click();await z.p.locator('#permission-section-choices').waitFor();const after=await trigger.boundingBox();assert.ok(['x','y','width','height'].every(k=>Math.abs(before[k]-after[k])<=1));
   await z.p.keyboard.press('Escape');await z.p.locator('#permission-section-choices').waitFor({state:'hidden'});assert.equal(await trigger.evaluate(n=>n===document.activeElement),true);
  }finally{await z.c.close();}
 }
 checks.push('grant via UI','use via UI','copy denied','confirm denied','revocation in existing session','audit log','inherit','profile impact','responsive/keyboard');
 console.log('PERMISSIONS_BROWSER_OK '+JSON.stringify(checks));
}finally{await writeFile(out+'/results.json',JSON.stringify({checks,files},null,2));await browser.close();}
