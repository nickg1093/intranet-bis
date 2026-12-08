// Real browser audit on disposable loopback fixture; never points to production.
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const base='http://127.0.0.1:3135',out='work/control-audit-browser';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'}),contexts=[],states=[],checks=[],failures=[];
const shot=async(p,n)=>p.screenshot({path:out+'/'+n+'.png'});
const presentation=new WeakMap();
const applyPresentation=async p=>{const style=presentation.get(p);if(style)await p.evaluate(({theme,zoom})=>{document.documentElement.dataset.theme=theme;document.documentElement.style.fontSize=zoom+'%';},style);};
const loading=p=>p.locator('#ui-loading').waitFor({state:'hidden'});
async function session(account,width=390,theme='dark',zoom=100){
 const c=await browser.newContext({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,colorScheme:theme,serviceWorkers:'block'});contexts.push(c);
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await c.route('**/api/auth/reminders',r=>r.fulfill({json:{access:{hidden:true},discussion:{hidden:true}}}));
 const p=await c.newPage();p.setDefaultTimeout(12000);
 p.on('pageerror',e=>failures.push({account,error:String(e)}));
 p.on('response',r=>{if(r.status()>=400&&new URL(r.url()).pathname.endsWith('.js'))failures.push({account,script:new URL(r.url()).pathname,status:r.status()});});
 if(account){assert.equal((await c.request.post(base+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}})).status(),200);await p.goto(base+'/');await p.waitForFunction(a=>document.getElementById('prof-mat')?.textContent===a,account);await loading(p);}
 else {await p.goto(base+'/login.html');assert.equal((await c.request.get(base+'/js/form-validation-ui.js?v=1')).status(),200);}
 presentation.set(p,{theme,zoom});await applyPresentation(p);return {p,c};
}
async function inspect(p,label){
 await loading(p);
 const result=await p.evaluate(()=>{
  const shown=e=>e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[inert]')&&(!e.checkVisibility||e.checkVisibility({contentVisibilityAuto:true,visibilityProperty:true}));
  const top=[...document.querySelectorAll('dialog:modal')].filter(shown).at(-1)||[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].filter(shown).at(-1);
  const visible=e=>shown(e)&&(!top||top.contains(e));
  const fields=[...document.querySelectorAll('input:not([type=hidden]),textarea,select')].filter(e=>visible(e)||e.tagName==='SELECT'&&visible(document.getElementById(e.id+'-trigger')||e)).map(e=>({id:e.id,type:e.type,required:e.required,disabled:e.disabled,readonly:e.readOnly||false,inputMode:e.inputMode||'',pattern:e.pattern||'',label:e.labels?.[0]?.textContent.trim()||e.getAttribute('aria-label')||'',picker:e.closest('.shift-picker-wrap')?.querySelector('button use')?.getAttribute('href')||document.getElementById(e.id+'-trigger')?.querySelector('use')?.getAttribute('href')||null,native:visible(e)&&(['date','time','datetime-local','month','week','color'].includes(e.type)||e.tagName==='SELECT')}));
  const controls=[...document.querySelectorAll('button,summary,a[href]')].filter(visible).map(e=>({id:e.id,label:e.getAttribute('aria-label')||e.textContent.trim().slice(0,100),kind:e.tagName,disabled:!!e.disabled,svg:e.querySelector('use')?.getAttribute('href')||null}));
  return {fields,controls,overflow:document.documentElement.scrollWidth>innerWidth+2};
 });
 states.push({label,...result});
 assert.ok(!result.overflow,label+' page overflow');
 assert.deepEqual(result.fields.filter(f=>f.native),[],label+' native controls');
 await shot(p,label);
 return result;
}
async function probePicker(p,id,label,{commit=false,hour='06',minute='15'}={}){
 const field=p.locator('#'+id);if(!await field.isVisible())return;
 const trigger=field.locator('..').locator(':scope > .shift-picker-trigger'),panel=p.locator('#picker-'+id);
 assert.equal(await field.getAttribute('type'),'text',id);
 assert.equal(await field.getAttribute('inputmode'),'numeric',id);
 assert.ok(await trigger.locator('use').getAttribute('href'));
 await trigger.click();await panel.waitFor();
 const g=await panel.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth,scroll:e.scrollWidth,client:e.clientWidth};});
 assert.ok(g.left>=-1&&g.right<=g.width+1&&g.scroll<=g.client+2,id+' '+JSON.stringify(g));
 await shot(p,label+'-'+id);
 if(commit){await panel.getByRole('group',{name:'Ore',exact:true}).getByRole('button',{name:hour,exact:true}).click();await panel.getByRole('group',{name:'Minuti',exact:true}).getByRole('button',{name:minute,exact:true}).click();await panel.getByRole('button',{name:'Imposta '+hour+':'+minute,exact:true}).click();assert.equal(await field.inputValue(),hour+':'+minute);}
 else await p.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});checks.push({id,action:commit?'picker select':'picker open/close',label});
}
async function probeMenu(p,id,label){
 const trigger=p.locator('#'+id+'-trigger');if(!await trigger.isVisible()||await trigger.isDisabled())return;
 const panel=p.locator('#'+id+'-choices,#'+id+'-options');
 assert.ok(await trigger.locator('use').getAttribute('href'),id+' missing SVG');await trigger.click();await panel.waitFor();await shot(p,label+'-'+id);
 const selected=panel.locator('[aria-selected="true"]:visible').first();if(await selected.isVisible()){await selected.click();checks.push({id,action:'select current option',label});}else await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});await p.waitForFunction(()=>!history.state?.aliChoice);
 checks.push({id,action:'open/close dropdown',label});
}
async function probeState(p,label){
 const state=await inspect(p,label);
 for(const f of state.fields){
  if(!f.id||f.disabled||f.readonly)continue;
  if(f.picker&&await p.locator('#picker-'+f.id).count()){await probePicker(p,f.id,label);if(/^(shift|catalog-report|swap|machine|gtfs)-/.test(f.id)&&!['gtfs-service-date','machine-service-date'].includes(f.id)){const input=p.locator('#'+f.id),previous=await input.inputValue(),date=await input.getAttribute('placeholder')==='GG/MM/AAAA';await input.fill(date?'25112026':'0615');assert.equal(await input.inputValue(),date?'25/11/2026':'06:15',f.id);await input.fill(previous);checks.push({id:f.id,action:'numeric fill/restore',label});}continue;}
  if(f.type==='select-one'&&f.picker){await probeMenu(p,f.id,label);continue;}
  if(f.type==='checkbox'&&/^(shift-meal|shift-forever|shift-extra-|shift-follow-catalog|catalog-report-|reg-privacy-ack|swap-manual-declare|swap-use-calendar|admin-show-inactive|document-visible)/.test(f.id)){const input=p.locator('#'+f.id),before=await input.isChecked();await input.setChecked(!before);assert.equal(await input.isChecked(),!before);await input.setChecked(before);checks.push({id:f.id,action:'toggle/restore',label});continue;}
  // Explicit write/restore for non-destructive text controls. Save actions below
  // are separately exercised end-to-end. Never capture the value of credentials.
  const input=p.locator('#'+f.id);if(!await input.isVisible()||!await input.isEditable()||!['text','search','email','password','textarea','number'].includes(f.type))continue;
  const previous=await input.inputValue(),value=f.type==='email'?'qa@example.invalid':f.type==='password'?'DemoPassword!8':f.type==='number'?'2':f.inputMode==='numeric'?'123456':'QA';
  await input.fill(value);assert.equal(await input.inputValue(),value,f.id);await input.fill(previous);if(await input.getAttribute('aria-expanded')==='true')await p.keyboard.press('Escape');checks.push({id:f.id,action:'write/restore',label});
 }
}
async function view(p,name){await p.goto(base+'/?view='+name);await p.locator('.app-view[data-view="'+name+'"]').waitFor();await loading(p);await applyPresentation(p);}
async function admin(p){if(!await p.locator('#btn-admin').isVisible())await p.locator('#nav-more summary').click();await p.locator('#btn-admin').click();await p.locator('#modal-admin').waitFor();await loading(p);if(!await p.locator('.admin-service-tools').evaluate(n=>n.open))await p.locator('.admin-service-tools > summary').click();}
async function digits(p,id,raw,expected){const f=p.locator('#'+id);await f.fill('');await f.pressSequentially(raw);assert.equal(await f.inputValue(),expected,id);checks.push({id,action:'numeric keyboard sequence',expected});}
try{
 const guest=await session(null);await probeState(guest.p,'01-accesso');await guest.p.locator('#form-login [type=submit]').click();await guest.p.locator('.field-validation-error').first().waitFor();await shot(guest.p,'01-accesso-errore');await guest.p.locator('#show-register').click();await probeState(guest.p,'02-registrazione');
 try{
 const m=await session('DEMO3'),p=m.p;
 await view(p,'turni');await p.locator('#shift-add').click();await p.locator('#shift-pane-editor').waitFor();
 await p.waitForFunction(()=>!document.getElementById('shift-code').disabled);
 await probeState(p,'03-calendario-inserimento');await p.locator('#shift-code-toggle').click();await p.locator('#shift-code-options').waitFor();await shot(p,'03-codici-turno');await p.keyboard.press('Escape');
 await digits(p,'shift-date','25112026','25/11/2026');
 await p.locator('#shift-code').fill('QAAUDIT144');await p.keyboard.press('Escape');await p.locator('#shift-start').click();
 await digits(p,'shift-start','0600','06:00');await digits(p,'shift-end','1230','12:30');
 await digits(p,'shift-paid','0615','06:15');await probePicker(p,'shift-paid','04-calendario-durata',{commit:true});
 await p.locator('#shift-note').fill('Nota privata QA');await p.locator('#shift-form [type=submit]').click();await p.locator('#shift-review-modal').waitFor();await probeState(p,'05-calendario-conferma');
 await p.locator('#shift-review-confirm').click();await p.locator('#shift-pane-calendar').waitFor();await loading(p);
 const saved=await (await m.c.request.get(base+'/api/shifts?from=2026-11-25&to=2026-11-25')).json();assert.ok(saved.items.some(x=>x.code==='QAAUDIT144'&&x.paid_minutes===375));
 await p.locator('.shift-chip').filter({hasText:'QAAUDIT144'}).click();await p.locator('#shift-report-missing').click();await p.locator('#catalog-report-dialog[open]').waitFor();await probeState(p,'06-segnalazione');
 const fields=['linea','codice','inizio','fine','ore_retribuite','turno_macchina','pontile_cambio','cavana','attivita','valido_dal','valido_al'];
 const required=['linea','codice','inizio','fine','ore_retribuite'];
 for(const id of fields)assert.equal(await p.locator('#catalog-report-'+id).evaluate(n=>n.required),required.includes(id),id);
 await p.locator('#catalog-report-linea').fill('Arancio');await digits(p,'catalog-report-ore_retribuite','0615','06:15');await probePicker(p,'catalog-report-ore_retribuite','07-segnalazione-durata',{commit:true});
 for(const id of ['valido_dal','valido_al']){await digits(p,'catalog-report-'+id,'25112026','25/11/2026');await p.locator('#catalog-report-'+id).fill('');}
 await p.locator('#catalog-report-turno_macchina').fill('QA0');await p.locator('#catalog-report-pontile_cambio').fill('Ferrovia');await p.locator('#catalog-report-cavana').fill('QA');await p.locator('#catalog-report-attivita').fill('Servizio');
 const posted=p.waitForResponse(r=>r.url().endsWith('/api/shifts/catalog/reports')&&r.request().method()==='POST');await p.locator('#catalog-report-submit').click();assert.ok((await posted).ok());await p.locator('#catalog-report-dialog').waitFor({state:'hidden'});
 const a=await session('DEMO'),q=a.p;await admin(q);await inspect(q,'08-admin-strumenti');
 const size=await q.locator('.admin-operations > .btn,.admin-operations > details > summary.admin-service-trigger').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n),i=n.querySelector('svg').getBoundingClientRect();return {w:r.width,h:r.height,font:s.fontSize,icon:i.width,left:r.left};}));assert.equal(size.length,5);assert.ok(size.every(x=>Math.abs(x.w-size[0].w)<2&&Math.abs(x.left-size[0].left)<2&&x.h>=44&&x.font===size[0].font&&Math.abs(x.icon-size[0].icon)<1),JSON.stringify(size));
 await q.locator('#admin-catalog-reports').click();await q.locator('#catalog-report-list button').filter({hasText:'QAAUDIT144'}).click();await probeState(q,'09-admin-approvazione');
 for(const id of fields)assert.equal(await q.locator('#catalog-report-'+id).evaluate(n=>n.required),required.includes(id),id);
 assert.equal(await q.locator('#catalog-report-valido_dal').inputValue(),'');assert.equal(await q.locator('#catalog-report-valido_al').inputValue(),'');
 const accepted=q.waitForResponse(r=>/\/api\/admin\/catalog\/reports\/\d+$/.test(r.url())&&r.request().method()==='POST');await q.locator('#catalog-report-submit').click();const approval=await accepted;assert.ok(approval.ok(),await approval.text());await q.locator('#catalog-report-status').filter({hasText:'Turno approvato'}).waitFor();
 const catalog=await (await m.c.request.get(base+'/api/shifts/catalog')).json();assert.ok(catalog.items.some(x=>x.codice==='QAAUDIT144'&&!x.valido_dal&&!x.valido_al&&x.ore_retribuite==='06:15'));checks.push({action:'calendar -> report -> approve unbounded validity'});
 await view(p,'turni');await p.locator('.shift-chip').filter({hasText:'QAAUDIT144'}).click();await p.locator('#shift-preview-edit').click();assert.equal(await p.locator('#shift-paid').inputValue(),'06:15');await inspect(p,'33-calendario-modifica-precompilata');await p.locator('#shift-end').fill('13:00');await p.locator('#shift-end').dispatchEvent('change');assert.equal(await p.locator('#shift-paid').inputValue(),'06:45');await p.locator('#shift-end').fill('12:30');await p.locator('#shift-end').dispatchEvent('change');assert.equal(await p.locator('#shift-paid').inputValue(),'06:15');await p.locator('#shift-note').fill('Nota privata modificata QA');assert.deepEqual(await p.locator('#shift-form').evaluate(n=>[...n.elements].filter(e=>e.willValidate&&!e.validity.valid).map(e=>({id:e.id,reason:e.validationMessage}))),[]);await p.locator('#shift-form [type=submit]').click();await p.locator('#shift-review-modal').waitFor();await probeState(p,'33-calendario-modifica');await p.locator('#shift-review-scope-trigger').click();await p.locator('#shift-review-scope-choices [data-value="single"]').click();await p.waitForFunction(()=>!history.state?.aliChoice);await p.locator('#shift-review-confirm').click();await p.locator('#shift-pane-calendar').waitFor();await loading(p);const updated=await (await m.c.request.get(base+'/api/shifts?from=2026-11-25&to=2026-11-25')).json();assert.ok(updated.items.some(x=>x.code==='QAAUDIT144'&&x.note==='Nota privata modificata QA'&&x.paid_minutes===375));
 await p.locator('.shift-chip').filter({hasText:'QAAUDIT144'}).click();await p.locator('#shift-preview-delete').click();await probeState(p,'34-calendario-eliminazione');await p.locator('#shift-delete-scope-trigger').click();await p.locator('#shift-delete-scope-choices [data-value="future_code"]').click();await p.waitForFunction(()=>!history.state?.aliChoice);await p.locator('#shift-delete-confirm').getByRole('button',{name:'Annulla',exact:true}).click();await p.locator('#shift-preview-delete').click();assert.equal(await p.locator('#shift-delete-scope').inputValue(),'single');await p.locator('#shift-delete-confirm').getByRole('button',{name:'Conferma eliminazione',exact:true}).click();await p.locator('.shift-chip').filter({hasText:'QAAUDIT144'}).waitFor({state:'detached'});const deleted=await (await m.c.request.get(base+'/api/shifts?from=2026-11-25&to=2026-11-25')).json();assert.ok(!deleted.items.some(x=>x.code==='QAAUDIT144'));checks.push({action:'calendar edit, choose scope, cancel, delete single'});
 }catch(e){failures.push({scenario:'calendar-report-approval',error:String(e)});console.error(e);}
 const a=await session('QA01'),q=a.p;await admin(q);await q.locator('#modal-admin').waitFor();await q.locator('#admin-otp-tools > summary').click();await q.locator('#admin-otp-reference').waitFor();await probeState(q,'10-admin-verifica-assistita');await q.locator('#admin-otp-history > summary').click();await q.locator('#admin-otp-history-refresh').waitFor();await probeState(q,'11-admin-storico');await q.locator('#admin-otp-tools > summary').click();await q.locator('#admin-seasonal-tools > summary').click();await q.locator('#admin-seasonal-status').filter({hasText:'Archivio'}).waitFor();await probeState(q,'12-admin-GTFS');
 await q.locator('.modal-close-admin').click();
 const scenarios=[];
 const run=async(label,fn)=>{try{await fn();}catch(e){failures.push({scenario:label,error:String(e)});console.error(label,e);await shot(q,'failure-'+label).catch(()=>{});}};
 await run('admin-edit',async()=>{await q.goto(base+'/');await admin(q);const edit=q.locator('.admin-edit-open').first();await edit.click();await q.locator('#admin-edit-modal').waitFor();await probeState(q,'28-admin-modifica-account');await q.locator('#admin-edit-cancel').click();});
 await run('notifiche',async()=>{await q.goto(base+'/');await q.locator('#btn-notifications').click();await q.locator('#modal-notifications').waitFor();await inspect(q,'29-notifiche');for(const btn of await q.locator('[data-notification-filter]:visible').all()){await btn.click();await loading(q);checks.push({action:'notification filter',label:await btn.textContent()});}await q.keyboard.press('Escape');});
 await run('orari',async()=>{await view(q,'orari');
 for(const tab of ['transit','list','map','assignments']){await q.locator('#schedule-tab-'+tab).click();await loading(q);await probeState(q,'13-orari-'+tab);}
 const row=q.locator('button[data-machine-plan]').first();if(await row.isVisible()){await row.click();await q.locator('#machine-editor-dialog[open]').waitFor();await q.locator('#machine-boat-trigger').waitFor();await q.locator('#machine-boat option').nth(1).waitFor({state:'attached'});await loading(q);await probeState(q,'30-assegnazioni-editor');const modes=await q.locator('#machine-operation option').evaluateAll(nodes=>nodes.filter(n=>!n.disabled&&n.value).map(n=>n.value));for(const mode of modes){await q.locator('#machine-operation-trigger').click();await q.locator('#machine-operation-choices [data-value="'+mode+'"]').click();await q.waitForFunction(()=>!history.state?.aliChoice);const form=q.locator('#machine-assignments-form');assert.equal(await form.locator('#machine-boat').evaluate(n=>n.required),mode!=='remove');assert.equal(await form.locator('#machine-target').evaluate(n=>n.required),mode!=='add');await probeState(q,'42-assegnazioni-'+mode);}await q.keyboard.press('Escape');await q.locator('#machine-editor-dialog').waitFor({state:'hidden'});}
 const details=q.locator('#machine-operational-add');if(await details.isVisible()){if(!await details.evaluate(n=>n.open))await details.locator('summary').click();await probeState(q,'43-turno-operativo');}
 if(await q.locator('#machine-changes-details').isVisible()){await q.locator('#machine-changes-details').click();await q.locator('#machine-history-dialog[open]').waitFor();await probeState(q,'44-storico-assegnazioni');await q.locator('#machine-history-search-action').click();await q.keyboard.press('Escape');await q.locator('#machine-history-dialog').waitFor({state:'hidden'});}
 });
 await run('marea',async()=>{await view(q,'marea');await probeState(q,'14-marea');await q.locator('[data-tide-dialog="tide-transit-dialog"]').click();await q.locator('#tide-transit-dialog[open]').waitFor();await probeState(q,'35-transito-imbarcazione');await q.keyboard.press('Escape');await q.locator('#tide-transit-dialog').waitFor({state:'hidden'});for(const [id,attribute] of [['tide-forecast-dialog','data-tide-dialog'],['mose-dialog','data-tide-dialog'],['tide-enlarge-dialog','data-detail-dialog'],['tide-sources-dialog','data-detail-dialog']]){await q.locator('['+attribute+'="'+id+'"]').click();await q.locator('#'+id+'[open]').waitFor();await probeState(q,'41-'+id);await q.keyboard.press('Escape');await q.locator('#'+id).waitFor({state:'hidden'});checks.push({action:'open/close detail',label:id});}});
 await run('meteo',async()=>{await view(q,'visibilita');for(const tab of ['visibilita','vento','altri']){
  await q.locator('#meteo-tab-'+tab).click();await probeState(q,'15-meteo-'+tab);
  const card=q.locator('[data-reading-key]:visible').first();await card.waitFor();await card.click();
  const root=q.locator('#meteo-history-'+tab);await root.waitFor();await root.locator('[data-history-visual] .meteo-history-svg,[data-history-visual] .meteo-history-table').first().waitFor();
  assert.equal(await root.locator('[data-field=hours]').inputValue(),'3');await probeState(q,'36-storico-'+tab);
  const hours=root.locator('#meteo-history-'+tab+'-hours-trigger');await hours.click();await q.locator('#meteo-history-'+tab+'-hours-choices [data-value="6"]').click();await q.waitForFunction(()=>!history.state?.aliChoice);
  await root.locator('[data-history-status]').filter({hasText:'ultime 6 ore'}).waitFor();
  await root.locator('[data-mode="table"]').click();await root.locator('.meteo-history-table').waitFor();await inspect(q,'37-storico-tabella-'+tab);
  await root.locator('[data-mode="chart"]').click();await root.locator('.meteo-history-svg').waitFor();
  await q.keyboard.press('Escape');await q.locator('#meteo-history-dialog').waitFor({state:'hidden'});checks.push({action:'meteo history station/interval and chart/table',label:tab});
 }});
 await run('flotta',async()=>{await view(q,'flotta');await probeState(q,'16-flotta');await q.locator('#fleet-tab-reports').click();await probeState(q,'17-discussioni');});
 await run('documenti',async()=>{await view(q,'documenti');await probeState(q,'18-documenti');await q.locator('#documents-manage').click();await q.locator('#documents-editor').waitFor();await probeState(q,'19-documenti-editor');if(await q.locator('#document-cancel').isVisible())await q.locator('#document-cancel').click();});
 await run('ordinanze',async()=>{await q.goto(base+'/ordinanze');await q.locator('#ordinances-query').waitFor();await probeState(q,'20-ordinanze');await q.locator('#ordinances-filter-toggle').click();await q.locator('#ordinances-filters').waitFor();await probeState(q,'38-ordinanze-filtri');await q.locator('#ordinances-reset').click();for(const b of await q.locator('button[data-period]:visible').all()){await b.click();checks.push({action:'ordinance period',label:await b.textContent()});}await q.locator('button[data-period="all"]').click();const evidence=q.locator('details.ordinances-evidence summary').first();if(await evidence.isVisible()){await evidence.click();await inspect(q,'39-ordinanza-espansa');await evidence.click();checks.push({action:'ordinance detail expand/collapse'});}await q.locator('[data-detail-dialog="ordinances-sources-dialog"]').click();await q.locator('#ordinances-sources-dialog[open]').waitFor();await inspect(q,'40-ordinanze-fonti');await q.keyboard.press('Escape');});
 await run('home-preferenze',async()=>{await q.goto(base+'/');await q.waitForFunction(()=>document.getElementById('prof-mat')?.textContent==='QA01');await loading(q);await q.locator('#home-customize').click();const dialog=q.locator('.home-order-dialog');await dialog.waitFor();await inspect(q,'45-home-personalizza');const order=await dialog.locator('li[data-panel-id]').evaluateAll(nodes=>nodes.map(n=>n.dataset.panelId));await dialog.locator('.move-down:not(:disabled)').first().click();assert.notDeepEqual(await dialog.locator('li[data-panel-id]').evaluateAll(nodes=>nodes.map(n=>n.dataset.panelId)),order);await dialog.locator('[data-reset]').click();await dialog.locator('[data-cancel]').click();await dialog.waitFor({state:'hidden'});checks.push({action:'home reorder, reset, cancel'});if(!await q.locator('#btn-favorites').isVisible())await q.locator('#nav-more summary').click();if(await q.locator('#btn-favorites').isVisible()){await q.locator('#btn-favorites').click();await q.locator('#modal-favorites').waitFor();await inspect(q,'46-preferiti');await q.locator('.modal-close-favorites').click();}});
 await run('calendario-riepilogo',async()=>{await view(q,'turni');await q.locator('#shift-tab-summary').click();await q.locator('#shift-pane-summary').waitFor();await q.locator('.shift-total').first().waitFor();await inspect(q,'47-riepilogo');await q.locator('#shift-summary-prev').click();await loading(q);await q.locator('#shift-summary-next').click();await loading(q);await q.locator('.shift-total').first().click();await q.locator('#shift-summary-modal').waitFor();await inspect(q,'48-riepilogo-dettaglio');await q.locator('#shift-summary-dialog-close').click();await q.locator('#shift-tab-calendar').click();await q.locator('#shift-prev').click();await loading(q);await q.locator('#shift-next').click();await loading(q);await q.locator('#shift-today').click();await loading(q);checks.push({action:'calendar navigation and summary detail'});});
 await run('profilo',async()=>{await q.goto(base+'/');await q.waitForFunction(()=>document.getElementById('prof-mat')?.textContent==='QA01');if(!await q.locator('#btn-profile').isVisible())await q.locator('#nav-more summary').click();await q.locator('#btn-profile').click();await probeState(q,'21-profilo');for(const summary of await q.locator('#modal-profile details > summary:visible').all()){const open=await summary.evaluate(n=>n.parentElement.open);if(!open){await summary.click();await probeState(q,'49-profilo-espanso-'+states.length);await summary.click();checks.push({action:'profile disclosure open/close'});}}});
 await run('cambi',async()=>{await q.goto(base+'/cambi');await q.locator('#swap-main').waitFor();await q.locator('#swap-filter-toggle').click();await probeState(q,'24-cambi-filtri');await q.keyboard.press('Escape');await q.locator('.swap-sheet-overlay').waitFor({state:'hidden'});await q.locator('#swap-new').click();await q.locator('#swap-bundle-panel').getByRole('button',{name:/Offri un turno/}).click();await probeState(q,'25-cambi-offerta');if(await q.locator('#swap-manual').isVisible()){await q.locator('#swap-manual').check();await probeState(q,'26-cambi-manuale');}await q.locator('#swap-wanted-advanced-open').click();await probeState(q,'27-cambi-preferenze');await q.goto(base+'/cambi');await q.locator('#swap-main').waitFor();await q.locator('#swap-tab-roster').click();await q.locator('#swap-roster-period-open').click();await probeState(q,'31-prospetto-periodo');await q.keyboard.press('Escape');await q.locator('.swap-sheet-overlay').waitFor({state:'hidden'});await q.locator('#swap-roster-filters-open').click();await probeState(q,'32-prospetto-filtri');await q.keyboard.press('Escape');await q.locator('.swap-sheet-overlay').waitFor({state:'hidden'});await q.locator('[data-roster-mode=month]').click();await q.locator('#swap-roster-period-open').click();await probeState(q,'50-prospetto-mese');await q.keyboard.press('Escape');await q.locator('.swap-sheet-overlay').waitFor({state:'hidden'});await q.locator('#swap-tab-mine').click();await loading(q);await inspect(q,'51-i-miei-cambi');});
 for(const [width,theme,zoom]of [[320,'dark',200],[430,'light',100],[1280,'light',100]]){await run('viewport-'+width,async()=>{const s=await session('QA01',width,theme,zoom);await admin(s.p);await inspect(s.p,'22-admin-'+width+'-'+theme+'-'+zoom);await s.p.locator('.modal-close-admin').click();await view(s.p,'turni');await s.p.locator('#shift-add').click();await inspect(s.p,'23-calendario-'+width+'-'+theme+'-'+zoom);await probePicker(s.p,'shift-date','23-'+width);await probePicker(s.p,'shift-paid','23-'+width);await s.c.close();});}
 assert.deepEqual(failures,[]);console.log('CONTROL_AUDIT_OK '+states.length+' states; '+checks.length+' interactions');
}finally{await writeFile(out+'/results.json',JSON.stringify({states,checks,failures,limitations:['Browser Chromium emulation, no physical keyboard or real OS picker','Destructive actions on disposable fixture only','Existing dedicated workflows separately cover full swap, OTP, documents, permissions, notifications and assignments state machines']},null,2));await Promise.all(contexts.map(c=>c.close().catch(()=>{})));await browser.close();}
