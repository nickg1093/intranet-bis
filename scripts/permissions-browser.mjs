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
async function openTarget(p,u){
 await p.locator('#admin-search').fill(u.matricola);
 await p.locator('[data-user-id="'+u.id+'"] .admin-permissions-open').click();
 await p.locator('#permission-dialog[open]').waitFor();await row(p).waitFor();await loading(p);
}
const closePanel=async p=>{await p.keyboard.press('Escape');await p.locator('#permission-dialog').waitFor({state:'hidden'});};
const refreshAccess=async p=>{await p.bringToFront();await p.waitForFunction(()=>!document.hidden);const response=p.waitForResponse(r=>r.url().endsWith('/api/auth/me'));await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));assert.equal((await response).status(),200);};
async function adminPanel(p,u){
 const more=p.locator('#nav-more');if(!await more.evaluate(e=>e.open))await more.locator('summary').click();
 await p.locator('#btn-admin').click();await p.locator('#admin-users').waitFor();await loading(p);
 await p.locator('#admin-search').fill(u.matricola);
 await p.locator('[data-user-id="'+u.id+'"] .admin-permissions-open').click();
 await p.locator('#permission-dialog[open]').waitFor();await p.locator('[data-permission-id="assignments.operations"]').waitFor();await loading(p);
}
const row=(p,cap='assignments.operations')=>p.locator('[data-permission-id="'+cap+'"]');
async function rule(p,mode,reason,name,cap='assignments.operations'){
 await row(p,cap).click();await p.locator('#permission-edit').waitFor();assert.equal(await p.locator('#permission-rules').isVisible(),false);await loading(p);
 await choose(p,'permission-mode',mode==='Eredita'?'Usa la regola del ruolo o della qualifica':mode);
 await p.locator('#permission-save').waitFor();await p.waitForFunction(()=>!document.getElementById('permission-save').disabled);await loading(p);
 await shot(p,name+'-anteprima');await p.locator('#permission-save').click();await p.locator('#permission-status').filter({hasText:'Regola salvata'}).waitFor();await loading(p);
 assert.equal(await row(p,cap).evaluate(n=>n===document.activeElement),true);assert.equal(await p.locator('#permission-edit').isVisible(),false);await shot(p,name+'-salvata');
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
 assert.equal(await a.p.locator('[data-permission-id]').count(),6);
 assert.match(await a.p.locator('#permission-target').innerText(),/Marinaio/);
 await shot(a.p,'ux-elenco-390-light');
 // Cancellation leaves both the stored rule and the user's access unchanged.
 await row(a.p).click();await loading(a.p);await choose(a.p,'permission-mode','Consenti');
 await a.p.waitForFunction(()=>!document.getElementById('permission-save').disabled);
 await shot(a.p,'ux-modifica-390-light');
 await a.p.locator('#permission-cancel').click();assert.match(await row(a.p).innerText(),/Non consentito/);
 assert.equal(await row(a.p).evaluate(n=>n===document.activeElement),true);
 // A failed save must retain the edit and allow an explicit retry.
 await row(a.p).click();await loading(a.p);await choose(a.p,'permission-mode','Consenti');
 await a.p.waitForFunction(()=>!document.getElementById('permission-save').disabled);
 const url=base+'/api/admin/permissions';
 const reject=route=>route.request().method()==='POST'?route.fulfill({status:503,json:{error:'Errore QA di salvataggio'}}):route.continue();
 await a.p.route(url,reject);await a.p.locator('#permission-save').click();await a.p.locator('#permission-status').filter({hasText:'Errore QA di salvataggio'}).waitFor();await loading(a.p);
 assert.equal(await a.p.locator('#permission-edit').isVisible(),true);assert.equal(await a.p.locator('#permission-save').isEnabled(),true);
 await a.p.unroute(url,reject);await a.p.locator('#permission-cancel').click();assert.match(await row(a.p).innerText(),/Non consentito/);
 // Moderation alone must not grant access to discussion.
 await row(a.p,'discussion.management').click();await loading(a.p);await choose(a.p,'permission-mode','Consenti');
 await a.p.waitForFunction(()=>!document.getElementById('permission-save').disabled);
 assert.match(await a.p.locator('#permission-impact-text').innerText(),/Resta non consentito/);assert.match(await a.p.locator('#permission-impact-text').innerText(),/accesso alle Discussioni/);
 await shot(a.p,'ux-dipendenza-bloccata');await a.p.locator('#permission-save').click();await a.p.locator('#permission-status').filter({hasText:'Regola salvata'}).waitFor();await loading(a.p);
 assert.match(await row(a.p,'discussion.management').innerText(),/Non consentito.*Eccezione individuale/i);
 await rule(a.p,'Eredita','','ux-ripristino-dipendenza','discussion.management');
 checks.push('cancel, failure without losing edit, blocked dependency and restore');
 await rule(a.p,'Consenti','Concessione al marinaio di prova','02-concessione');
 // Lo stesso account resta autenticato. Una richiesta nuova alla lista applica la revisione.
 await m.p.locator('#machine-service-date').dispatchEvent('change');await m.p.locator('button[data-machine-plan="DIB0"]').filter({hasText:'Modifica'}).waitFor();
 assert.equal(await m.p.locator('#machine-copy-previous').isVisible(),true);
 await prepare(m.p,B,'14:30');assert.ok(await m.p.locator('#machine-operation option').count()>=1);
 await shot(m.p,'03-cambio-delegato');await m.p.locator('#machine-editor-confirm').click();await m.p.locator('#machine-editor-dialog').waitFor({state:'hidden'});
 assert.ok((await plan(m.c)).bands.some(b=>b.from===52200&&b.boat_id===B.id));await shot(m.p,'04-cambio-salvato');
 const copy=await m.c.request.get(base+'/api/machine-boats/copy-previous?date='+date);assert.equal(copy.status(),200);
 assert.equal((await m.c.request.get(base+'/api/machine-boats/changes?date='+date)).status(),403);
 await prepare(m.p,A,'19:00');await shot(m.p,'05-anteprima-prima-revoca');
 await rule(a.p,'Nega','Revoca del cambio barca di prova','06-revoca');
 const revocation=m.p.waitForResponse(r=>r.url().endsWith('/api/machine-boats/DIB0/plan')&&r.request().method()==='PUT');
 await m.p.locator('#machine-editor-confirm').click();assert.equal((await revocation).status(),403);
 await m.p.locator('#machine-editor-dialog').waitFor({state:'hidden'});await m.p.locator('button[data-machine-plan="DIB0"]').filter({hasText:'Dettagli'}).waitFor();
 assert.ok(!(await plan(m.c)).bands.some(b=>b.from===68400));assert.equal((await m.c.request.get(base+'/api/auth/me')).status(),200);
 await shot(m.p,'07-revoca-sessione-attiva');
 await a.p.locator('#permission-history-open').click();await a.p.locator('#permission-history-list').getByText('Consenti → Nega').waitFor();await shot(a.p,'08-registro');
 await a.p.locator('#permission-history-back').click();await row(a.p).waitFor();await rule(a.p,'Eredita','Ripristino regola iniziale','09-eredita');
 await a.p.keyboard.press('Escape');await a.p.locator('#permission-dialog').waitFor({state:'hidden'});
 assert.equal(await a.p.locator('[data-user-id="'+m.u.id+'"] .admin-permissions-open').evaluate(n=>n===document.activeElement),true);
 // Independently restricted assignment history: close open details on revocation.
 await openTarget(a.p,m.u);await rule(a.p,'Consenti','','10-storico','assignments.audit');
 await refreshAccess(m.p);await m.p.locator('#machine-changes-details').click();await m.p.locator('#machine-history-dialog[open]').waitFor();
 await shot(m.p,'11-storico-aperto');await rule(a.p,'Nega','','12-storico-revoca','assignments.audit');
 await refreshAccess(m.p);await m.p.locator('#machine-history-dialog').waitFor({state:'hidden'});await m.p.locator('#machine-changes-details').waitFor({state:'hidden'});
 await rule(a.p,'Eredita','','13-storico-eredita','assignments.audit');
 checks.push('assignment history grant and live revocation');
 // Document management: the public collection stays available.
 await rule(a.p,'Consenti','','14-documenti','documents.manage');
 await m.p.goto(base+'/?view=documenti');await loading(m.p);await m.p.locator('#documents-manage').click();await loading(m.p);
 const draft=m.p.locator('.document-row').filter({hasText:'Bozza QA permessi'});
 await draft.getByRole('button',{name:'Apri file'}).click();await m.p.locator('#document-preview[open]').waitFor();await shot(m.p,'15-bozza-aperta');
 await rule(a.p,'Nega','','16-documenti-revoca','documents.manage');await refreshAccess(m.p);
 await m.p.locator('#document-preview').waitFor({state:'hidden'});await draft.waitFor({state:'detached'});
 assert.equal(await m.p.locator('#document-preview-image').getAttribute('src'),null);
 await m.p.locator('.document-row').filter({hasText:'Documento pubblico QA'}).waitFor();
 await rule(a.p,'Eredita','','17-documenti-eredita','documents.manage');
 checks.push('documents grant and live preview revocation; public consultation unchanged');
 // Discussion access cannot expand the audience of existing messages.
 const old=await a.c.request.post(base+'/api/chat/messages',{data:{boat_id:A.id,body:'QA pubblico C/I preesistente'}});assert.equal(old.status(),201);
 await rule(a.p,'Consenti','','18-discussioni','discussion.access');
 await m.p.goto(base+'/');await m.p.waitForFunction(()=>document.getElementById('prof-mat')?.textContent==='BOATREAD');
 await m.p.evaluate(id=>document.dispatchEvent(new CustomEvent('opendiscussion',{detail:{boatId:id}})),A.id);
 await m.p.locator('#discussion-text').waitFor();await m.p.waitForFunction(()=>!document.getElementById('discussion-text')?.disabled);
 assert.ok(!(await m.p.locator('#discussion-log').innerText()).includes('QA pubblico C/I preesistente'));
 await m.p.locator('#discussion-text').fill('QA messaggio proprio');await m.p.locator('#discussion-send').click();
 await m.p.locator('#discussion-log').getByText('QA messaggio proprio').waitFor();await m.p.waitForFunction(()=>!document.getElementById('discussion-send')?.disabled);
 await m.p.locator('#discussion-log').getByRole('button',{name:'Rispondi'}).first().click();await m.p.locator('#discussion-reply').waitFor();
 await shot(m.p,'19-discussione-aperta');await rule(a.p,'Nega','','20-discussioni-revoca','discussion.access');await refreshAccess(m.p);
 await m.p.locator('#fleet-tab-reports').waitFor({state:'hidden'});await m.p.waitForFunction(()=>!document.getElementById('discussion-log')?.textContent&&!document.getElementById('discussion-reply-text')?.textContent);
 await rule(a.p,'Eredita','','21-discussioni-eredita','discussion.access');await closePanel(a.p);
 checks.push('discussion audience invariant and live access revocation');
 const c=await session('DEMO3');
 await openTarget(a.p,c.u);await rule(a.p,'Consenti','','22-moderazione','discussion.management');
 await refreshAccess(c.p);await c.p.evaluate(id=>document.dispatchEvent(new CustomEvent('opendiscussion',{detail:{boatId:id}})),A.id);
 await c.p.locator('#discussion-log').getByRole('button',{name:'Rimuovi'}).first().waitFor();await shot(c.p,'23-moderazione-aperta');
 await rule(a.p,'Nega','','24-moderazione-revoca','discussion.management');await refreshAccess(c.p);
 await c.p.locator('#discussion-log').getByText('QA pubblico C/I preesistente').waitFor();
 await c.p.locator('#discussion-log').getByRole('button',{name:'Rimuovi'}).first().waitFor({state:'detached'});
 await rule(a.p,'Eredita','','25-moderazione-eredita','discussion.management');await closePanel(a.p);await c.c.close();
 checks.push('moderation grant and live revocation without loss of consultation');
 const i=await session('DEMO4');
 await i.p.locator('[data-open-view="turni"]').click();await loading(i.p);
 await i.p.locator('.shift-chip').filter({hasText:'QAMISSING'}).click();assert.equal(await i.p.locator('#shift-report-missing').isVisible(),false);await i.p.keyboard.press('Escape');
 await openTarget(a.p,i.u);await rule(a.p,'Consenti','','26-segnalazioni','catalog.contribute');
 await refreshAccess(i.p);await i.p.waitForFunction(()=>!document.getElementById('ui-loading')||document.getElementById('ui-loading').hidden);
 await i.p.locator('.shift-chip').filter({hasText:'QAMISSING'}).click();await i.p.locator('#shift-report-missing').click();await i.p.locator('#catalog-report-dialog[open]').waitFor();
 await shot(i.p,'27-segnalazione-aperta');await rule(a.p,'Nega','','28-segnalazioni-revoca','catalog.contribute');await refreshAccess(i.p);
 await i.p.locator('#catalog-report-dialog').waitFor({state:'hidden'});await rule(a.p,'Eredita','','29-segnalazioni-eredita','catalog.contribute');await closePanel(a.p);await i.c.close();
 checks.push('catalog contribution grant and open form revocation');
 for(const [width,theme,zoom] of [[320,'light',100],[320,'dark',200],[390,'light',100],[390,'dark',100],[1280,'light',100],[1280,'dark',200]]){
  const z=await session('DEMO',width,theme,zoom);try{await adminPanel(z.p,m.u);
   const d=z.p.locator('#permission-dialog');const bounds=await d.evaluate(n=>({client:n.clientWidth,scroll:n.scrollWidth,width:innerWidth,rect:n.getBoundingClientRect().toJSON()}));assert.ok(bounds.scroll<=bounds.client+1&&bounds.rect.left>=-1&&bounds.rect.right<=bounds.width+1,JSON.stringify(bounds));
   await shot(z.p,'layout-'+width+'-'+theme+'-'+zoom);assert.ok(await row(z.p).evaluate(n=>parseFloat(getComputedStyle(n).borderTopLeftRadius)<n.getBoundingClientRect().height/2));
   const scroll=await d.evaluate(n=>{const h=n.querySelector('.modal-header'),b=n.querySelector('#permission-body'),top=h.getBoundingClientRect().top;b.scrollTop=b.scrollHeight;return {top,after:h.getBoundingClientRect().top,bodyTop:b.getBoundingClientRect().top,headerBottom:h.getBoundingClientRect().bottom,bodyScroll:b.scrollTop,dialogScroll:n.scrollTop,overflow:getComputedStyle(b).overflowY};});assert.ok(Math.abs(scroll.top-scroll.after)<=1&&scroll.bodyTop>=scroll.headerBottom-1&&scroll.dialogScroll===0&&scroll.overflow==='auto',JSON.stringify(scroll));
   await row(z.p).focus();await row(z.p).press('Enter');await loading(z.p);const trigger=z.p.locator('#permission-mode-trigger');await trigger.scrollIntoViewIfNeeded();const before=await trigger.boundingBox();await trigger.click();await z.p.locator('#permission-mode-choices').waitFor();const after=await trigger.boundingBox();assert.ok(['x','y','width','height'].every(k=>Math.abs(before[k]-after[k])<=1));
   await z.p.keyboard.press('Escape');await z.p.locator('#permission-mode-choices').waitFor({state:'hidden'});assert.equal(await trigger.evaluate(n=>n===document.activeElement),true);
   await shot(z.p,'edit-'+width+'-'+theme+'-'+zoom);
   await z.p.keyboard.press('Escape');await row(z.p).waitFor();assert.equal(await row(z.p).evaluate(n=>n===document.activeElement),true);
  }finally{await z.c.close();}
 }
 checks.push('grouped assignment grant','use via UI','history remains restricted','revocation in existing session','audit log','inherit','responsive/keyboard');
 console.log('PERMISSIONS_BROWSER_OK '+JSON.stringify(checks));
}finally{await writeFile(out+'/results.json',JSON.stringify({checks,files},null,2));await browser.close();}
