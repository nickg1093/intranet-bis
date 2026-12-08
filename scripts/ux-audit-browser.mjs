// Cross-section UX audit, real app + disposable fixture. Never use a deployed URL.
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135';
assert.equal(new URL(base).hostname,'127.0.0.1');
const output=path.resolve('work/ux-audit-browser');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.REVIEW_BROWSER_CHANNEL||'chrome'});
const results=[],errors=[],screenshots=[];
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function session(account,width=390,theme='light'){
 const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,colorScheme:theme,isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
 const response=await context.request.post(base+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}});
 assert.equal(response.status(),200,account+' fixture login');
 assert.ok((await context.cookies()).some(c=>c.name==='auth_token'&&c.expires>Date.now()/1000),'Fixture session must be valid at real wall-clock time');
 const page=await context.newPage();page.setDefaultTimeout(15000);
 page.on('pageerror',e=>errors.push({account,width,theme,message:e.message}));
 page.on('response',r=>{if(r.status()===429)console.error('UX_RATE_LIMIT '+account+' '+new URL(r.url()).pathname);});
 return {context,page};
}
async function ready(page,account){
 await page.goto(base+'/');
 await page.waitForFunction(account=>document.getElementById('prof-mat')?.textContent===account,account);
 await page.locator('#ui-loading').waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.getElementById('home-tide')?.textContent==='90');
}
async function home(page){
 const back=page.locator('#btn-back');
 if(await back.isVisible())await back.click();
 await page.locator('#dashboard').waitFor({state:'visible'});
 await page.locator('#ui-loading').waitFor({state:'hidden'});
}
async function open(page,view){
 await home(page);await page.locator('[data-open-view="'+view+'"]').click();
 await page.locator('.app-view[data-view="'+view+'"]').waitFor({state:'visible'});
 await page.locator('#ui-loading').waitFor({state:'hidden'});
}
async function capture(page,label,width,theme,{enlarged=false}={}){
 const data=await page.evaluate(expected=>{
  const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
  const root=document.documentElement;
  const tabs=[...document.querySelectorAll('.app-view [role=tab],#modal-admin [role=tab]')].filter(visible).map(e=>{
   const s=getComputedStyle(e),r=e.getBoundingClientRect();
   return {id:e.id,text:e.textContent.trim(),font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,height:r.height,width:r.width,radius:s.borderRadius,border:s.borderColor,selected:e.getAttribute('aria-selected'),scroll:e.scrollWidth,client:e.clientWidth};
  });
  const unnamed=[...document.querySelectorAll('button,input:not([type=hidden]),select,textarea,summary')].filter(e=>visible(e)&&!e.disabled&&!e.getAttribute('aria-label')&&!e.getAttribute('aria-labelledby')&&!e.title&&!e.textContent.trim()&&!e.labels?.length).map(e=>e.id||e.className);
  return {expected,inner:innerWidth,client:root.clientWidth,scroll:root.scrollWidth,visual:visualViewport?.width,scale:visualViewport?.scale,theme:root.dataset.theme,bodyFont:getComputedStyle(document.body).fontFamily,tabs,unnamed,overflow:[...document.querySelectorAll('body *')].filter(e=>visible(e)&&e.getBoundingClientRect().right>expected+1).slice(0,20).map(e=>({id:e.id,tag:e.tagName,cls:typeof e.className==='string'?e.className:'',right:Math.round(e.getBoundingClientRect().right)}))};
 },width);
 const name=width+'-'+theme+'-'+label+'.png';await page.screenshot({path:path.join(output,name),fullPage:!(await page.locator('.modal-overlay:not([hidden])').count())});
 screenshots.push(name);results.push({label,width,theme,enlarged,...data});
 console.log('UX_GEOMETRY '+label+' '+JSON.stringify(data));
 assert.equal(data.theme,theme,label+' account theme');
 assert.ok(Math.abs(data.inner-width)<=1&&data.scroll<=width+1&&data.client<=width+1&&Math.abs((data.visual??width)-width)<=1,label+' horizontal overflow '+JSON.stringify(data));
 assert.match(data.bodyFont,/system-ui|sans-serif/);
 assert.deepEqual(data.unnamed,[],label+' unnamed controls');
 for(const tab of data.tabs){assert.ok(tab.height>=44&&tab.width>=44,label+' touch target '+JSON.stringify(tab));assert.ok(tab.scroll<=tab.client+1,label+' clipped tab '+JSON.stringify(tab));}
}
async function notification(page,body,id,{slow=false,fail=false}={}){
 const loading=page.locator('#ui-loading');
 const handler=async route=>{if(slow||fail)await pause(700);if(fail)return route.fulfill({status:503,json:{error:'Synthetic read failure'}});return route.continue();};
 await page.route('**/api/notifications/read',handler);
 try{
  if(!await page.locator('#btn-notifications').isVisible())await page.locator('#nav-more summary').click();
  await page.locator('#btn-notifications').click();
  await page.locator('[data-notification-filter=discussion]').waitFor();await page.locator('[data-notification-filter=discussion]').click();
  const item=page.locator('[data-notification-key^="discussion:'+id+':"][data-unread=true]').first();await item.waitFor();
  const start=Date.now();await item.click();
  if(slow||fail){await loading.waitFor({state:'visible'});assert.equal(await page.locator('#ui-loading:not([hidden])').count(),1);}
  if(fail){await page.locator('#notification-status').filter({hasText:'Lettura non registrata'}).waitFor();await loading.waitFor({state:'hidden'});assert.equal(await page.locator('#modal-notifications').isVisible(),true);assert.equal(await item.isVisible(),true);await page.locator('#notification-close').click();}
  else{await page.locator('#discussion-log .discussion-message').filter({hasText:body}).waitFor();await loading.waitFor({state:'hidden'});assert.equal(await page.locator('#discussion-boat').inputValue(),String(id));assert.equal(await page.locator('#modal-notifications').isHidden(),true);await page.locator('.discussion-history .report-watermark').waitFor({state:'visible'});}
  const result={label:'notification-'+(fail?'read-error':slow?'slow':'normal'),elapsedMs:Date.now()-start,synthetic:true,passed:true};
  results.push(result);console.log('UX_NOTIFICATION_OK '+JSON.stringify(result));
 }catch(e){
  await page.screenshot({path:path.join(output,'notification-'+(fail?'fail':slow?'slow':'normal')+'-failure.png')}).catch(()=>{});
  console.error('UX_NOTIFICATION_FAILURE '+JSON.stringify(await page.evaluate(()=>({status:document.getElementById('notification-status')?.textContent,discussion:document.getElementById('discussion-status')?.textContent,boat:document.getElementById('discussion-boat')?.value,view:[...document.querySelectorAll('.app-view')].find(e=>!e.hidden)?.dataset.view,dialogs:[...document.querySelectorAll('[role=dialog]')].filter(e=>e.getClientRects().length).map(e=>e.getAttribute('aria-labelledby'))})).catch(()=>null)));
  throw e;
 }finally{await page.unroute('**/api/notifications/read',handler);}
}
try{
 for(const width of [320,390,430,1280])for(const theme of ['light','dark']){
  const {context,page}=await session('DEMO',width,theme);
  try{
   await ready(page,'DEMO');await capture(page,'home',width,theme);
   await open(page,'marea');await capture(page,'E12-marea',width,theme);
   await open(page,'visibilita');await capture(page,'E04-E11-meteo',width,theme);
   await page.locator('#meteo-tab-vento').click();await capture(page,'E04-vento',width,theme);
   await page.locator('#meteo-tab-altri').click();await capture(page,'E04-altri-dati',width,theme);
   await page.locator('[data-detail-dialog="meteo-sources-dialog"]').click();await page.locator('#meteo-sources-dialog[open]').waitFor();assert.equal(await page.locator('#meteo-check-time').isVisible(),true);await page.keyboard.press('Escape');await page.locator('#meteo-sources-dialog').waitFor({state:'hidden'});
   await open(page,'flotta');await page.locator('#fleet-tab-reports').click();await page.waitForFunction(()=>document.querySelector('#discussion-boat')?.options.length>1);await page.locator('#ui-loading').waitFor({state:'hidden'});
   assert.equal(await page.locator('.discussion-history').isHidden(),true);assert.equal(await page.locator('#discussion-compose').isHidden(),true);
   await capture(page,'E05-discussioni-senza-barca',width,theme);
   const id=await page.locator('#discussion-boat option').nth(1).getAttribute('value');
   await page.locator('#discussion-boat').evaluate((node,id)=>{node.value=id;node.dispatchEvent(new Event('change',{bubbles:true}));},id);
   await page.locator('#discussion-compose').waitFor({state:'visible'});
   assert.match(await page.locator('#discussion-status').innerText(),/Nessun messaggio/);
   assert.equal(await page.locator('#discussion-text').isEnabled(),true);
   await capture(page,'E05-discussioni-vuote',width,theme);
   await open(page,'orari');
   assert.match(await page.locator('#schedule-tab-list').innerText(),/Partenze/);assert.match(await page.locator('#schedule-tab-assignments').innerText(),/Assegnazioni/);
   await capture(page,'E04-E06-E10-orari',width,theme);
   await page.locator('#schedule-tab-list').click();await capture(page,'E06-partenze',width,theme);
   await page.locator('#schedule-tab-assignments').click();await capture(page,'E06-assegnazioni',width,theme);
   await page.locator('#schedule-tab-transit').click();assert.equal(await page.locator('#schedule-open-ordinances').isVisible(),true);
   await open(page,'turni');await capture(page,'E04-calendario',width,theme);
   await page.locator('[data-shift-pane="summary"]').click();await capture(page,'E04-riepilogo',width,theme);
   await home(page);if(!await page.locator('#btn-profile').isVisible())await page.locator('#nav-more summary').click();await page.locator('#btn-profile').click();assert.equal(await page.locator('#modal-profile [data-app-update]').count(),0);
   await capture(page,'E08-profilo',width,theme);await page.locator('.modal-close-prof').click();
   await page.locator('#nav-more summary').click();assert.equal(await page.locator('#nav-more-actions [data-app-update]').count(),1);
   await capture(page,'E07-menu',width,theme);
   // Viewport capture may change the header's overflow layout. Reopen only
   // if actually closed, then keep the real click and authorization checks.
   if(!await page.locator('#nav-more').evaluate(e=>e.open))await page.locator('#nav-more summary').click();
   await page.locator('#btn-admin').click();await page.locator('#admin-users .admin-user').first().waitFor();await page.locator('#ui-loading').waitFor({state:'hidden'});
   assert.equal(await page.locator('.admin-service-tools').evaluate(e=>e.open),false);
   const row=page.locator('.admin-user').filter({hasText:'DEMO2@example.invalid'});await row.waitFor();await capture(page,'E14-elenco-utenti',width,theme);
   await row.getByRole('button',{name:'Modifica account',exact:true}).click();const edit=page.locator('#admin-edit-modal');await edit.waitFor();
   const group=edit.locator('#admin-edit-group'),original=await group.inputValue(),save=edit.locator('#admin-edit-save');
   assert.equal(await save.isDisabled(),true);
   await group.fill('Gruppo QA non salvato');assert.equal(await edit.locator('#admin-edit-dirty').isVisible(),true);assert.equal(await save.isEnabled(),true);
   await capture(page,'E14-modifica-non-salvata',width,theme);
   const rects=()=>edit.locator('#admin-edit-qualification-trigger,#admin-edit-access-trigger,#admin-edit-group').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height];}));
   await edit.locator('#admin-edit-qualification-trigger').scrollIntoViewIfNeeded();const before=await rects();await edit.locator('#admin-edit-qualification-trigger').click();await page.locator('#admin-edit-qualification-choices').waitFor();const after=await rects();
   assert.ok(before.every((r,i)=>r.every((v,j)=>Math.abs(v-after[i][j])<=1)),'Admin menu moved fields');
   await capture(page,'E14-tendina-qualifica',width,theme);await page.keyboard.press('Escape');await page.locator('#admin-edit-qualification-choices').waitFor({state:'hidden'});assert.equal(await edit.isVisible(),true);
   await edit.locator('#admin-edit-close').click();await page.locator('.ui-confirm').waitFor();await page.locator('.ui-confirm').getByRole('button',{name:'Annulla',exact:true}).click();assert.equal(await group.inputValue(),'Gruppo QA non salvato');
   await page.keyboard.press('Escape');await page.locator('.ui-confirm').getByRole('button',{name:'Esci senza salvare',exact:true}).click();await edit.waitFor({state:'hidden'});
   assert.equal(await row.getByRole('button',{name:'Modifica account',exact:true}).evaluate(n=>n===document.activeElement),true);
   await row.getByRole('button',{name:'Modifica account',exact:true}).click();await edit.waitFor();assert.equal(await group.inputValue(),original);assert.equal(await save.isDisabled(),true);await edit.locator('#admin-edit-close').click();await edit.waitFor({state:'hidden'});
   if(width===390&&theme==='dark'){
    // Prova reale di salvataggio su account fittizio, con un errore simulato prima dell'invio riuscito.
    const targetId=await row.getAttribute('data-user-id'),pattern='**/api/admin/users/'+targetId;
    await row.getByRole('button',{name:'Modifica account',exact:true}).click();await edit.waitFor();await group.fill('Gruppo QA salvato');
    const fail=async route=>{if(route.request().method()==='PATCH'){await pause(400);return route.fulfill({status:503,json:{error:'Errore di rete dimostrativo'}});}return route.continue();};
    await page.route(pattern,fail);await save.click();await page.locator('.ui-confirm').getByRole('button',{name:'Salva',exact:true}).click();
    await edit.locator('#admin-edit-status').getByText('Errore di rete dimostrativo',{exact:true}).waitFor();await page.locator('#ui-loading').waitFor({state:'hidden'});assert.equal(await group.inputValue(),'Gruppo QA salvato');assert.equal(await save.isEnabled(),true);
    await page.unroute(pattern,fail);
    let writes=0;const slow=async route=>{if(route.request().method()==='PATCH'){writes++;await pause(400);}return route.continue();};await page.route(pattern,slow);
    await save.click();await page.locator('.ui-confirm').getByRole('button',{name:'Salva',exact:true}).click();await page.locator('#ui-loading').waitFor({state:'visible'});assert.equal(await save.isDisabled(),true);
    await edit.waitFor({state:'hidden'});assert.equal(writes,1);await page.unroute(pattern,slow);
    assert.match(await row.innerText(),/Gruppo QA salvato/);
    await row.getByRole('button',{name:'Modifica account',exact:true}).click();await edit.waitFor();await group.fill(original);await save.click();await page.locator('.ui-confirm').getByRole('button',{name:'Salva',exact:true}).click();await edit.waitFor({state:'hidden'});
    assert.match(await row.innerText(),new RegExp(original));
    await row.getByRole('button',{name:'Modifica account',exact:true}).click();await edit.waitFor();await page.evaluate(()=>document.documentElement.style.fontSize='200%');await capture(page,'E14-modifica-200pct',width,theme,{enlarged:true});await page.evaluate(()=>document.documentElement.style.fontSize='');await page.keyboard.press('Escape');await edit.waitFor({state:'hidden'});
   }
   await page.locator('.admin-service-tools > summary').click();await capture(page,'E14-strumenti-servizio',width,theme);await page.locator('.modal-close-admin').click();
   if(width===390&&theme==='dark'){
    await page.evaluate(()=>document.documentElement.style.fontSize='200%');
    for(const view of ['marea','visibilita','flotta','orari','turni']){await open(page,view);await capture(page,'200pct-'+view,width,theme,{enlarged:true});}
    await page.evaluate(()=>document.documentElement.style.fontSize='');
    await home(page);await open(page,'orari');await page.locator('#schedule-open-ordinances').click();await page.waitForURL(/\/ordinanze\?from=orari/);await page.locator('#ordinances-back').click();await page.waitForURL(/view=orari/);await page.locator('.app-view[data-view=orari]').waitFor();
   }
   console.log('UX_MATRIX_OK '+width+' '+theme);
  }finally{await context.close();}
 }
 // Actual authorized chat and notification projection with a second synthetic captain.
 // A separate real account for the notification scenario prevents earlier
 // matrices from consuming its 600-request operational budget.
 const a=await session('QANOTIFY'),b=await session('DEMO3');
 try{
  const {page,context}=a;await ready(page,'QANOTIFY');
  const boats=await (await b.context.request.get(base+'/api/chat/boats')).json();assert.ok(boats.length>=2);
  const id=boats[0].id,second=boats[1].id;
  for(const [suffix,opts] of [['normal',{}],['slow',{slow:true}],['failure',{fail:true}]]){
   const msg='QA synthetic notification '+suffix;
   assert.equal((await b.context.request.post(base+'/api/chat/messages',{data:{boat_id:id,body:msg}})).status(),201);
   await ready(page,'QANOTIFY');await notification(page,msg,id,opts);
  }
  await notification(page,'QA synthetic notification failure',id);
  await page.locator('#discussion-text').fill('Bozza da conservare su errore');
  const failedSend=route=>route.request().method()==='POST'?route.fulfill({status:503,json:{error:'Errore sintetico invio'}}):route.continue();
  await page.route('**/api/chat/messages',failedSend);
  await page.locator('#discussion-send').click();await page.getByText('Errore sintetico invio',{exact:true}).waitFor();await page.locator('#ui-loading').waitFor({state:'hidden'});
  assert.equal(await page.locator('#discussion-text').inputValue(),'Bozza da conservare su errore');
  await page.unroute('**/api/chat/messages',failedSend);
  const failedRead=route=>route.fulfill({status:503,json:{error:'Errore sintetico lettura'}});
  await page.route('**/api/chat/messages?*',failedRead);
  await page.locator('#discussion-boat').evaluate((node,id)=>{node.value=id;node.dispatchEvent(new Event('change',{bubbles:true}));},String(second));
  await page.locator('#discussion-status').filter({hasText:'Errore sintetico lettura'}).waitFor();
  assert.equal(await page.locator('.discussion-history').isHidden(),true);assert.equal(await page.locator('#discussion-compose').isHidden(),true);
  await page.unroute('**/api/chat/messages?*',failedRead);
  results.push({label:'E05 chat error and draft preservation',passed:true});
 }finally{await a.context.close();await b.context.close();}
 for(const [account,allowed] of [['DEMO2',false],['DEMO4',true]]){
  const {page,context}=await session(account);try{
   await ready(page,account);
   console.log('UX_ROLE_START '+account);
   assert.equal((await context.request.get(base+'/api/chat/boats')).status(),allowed?200:403);
   assert.equal(await page.locator('#btn-admin').isHidden(),true);
   assert.equal((await context.request.get(base+'/api/admin/users')).status(),403);
   if(allowed){
    // The earlier synthetic captain messages are unread by this inspector.
    // The Home panel intentionally opens the unread-discussions chooser first.
    const unread=page.locator('#home-discussion-unread');
    await unread.waitFor({state:'visible'});
    await page.locator('[data-open-view="flotta"]').click();
    await page.locator('#fleet-vessel').waitFor({state:'visible'});
    await page.locator('#btn-back').click();
    await page.locator('#home-discussion-unread-action').click();
    const chooser=page.getByRole('dialog',{name:'Discussioni non lette',exact:true});
    await chooser.waitFor({state:'visible'});
    await page.screenshot({path:path.join(output,'390-light-E05-inspector-unread-chooser.png')});
    await chooser.locator('.unread-discussions-list button').first().click();
    await chooser.waitFor({state:'hidden'});
    await page.locator('.app-view[data-view="flotta"]').waitFor({state:'visible'});
    await page.locator('#discussion-log .discussion-message').filter({hasText:'QA synthetic notification failure'}).waitFor();
    await page.locator('.discussion-history .report-watermark').waitFor({state:'visible'});
    await page.locator('#ui-loading').waitFor({state:'hidden'});
    await capture(page,'E05-inspector-authorized-discussion',390,'light');
   }else{
    assert.equal(await page.locator('#home-discussion-unread').isHidden(),true);
    await open(page,'flotta');
    assert.equal(await page.locator('.discussion-surface').count(),0);
    await capture(page,'E05-sailor-discussion-denied',390,'light');
   }
   assert.equal(await page.locator('#fleet-tab-reports').isVisible(),allowed);
   results.push({label:'E05-E14-role-'+account,discussionAllowed:allowed,adminAllowed:false,passed:true});
   console.log('UX_ROLE_OK '+account);
  }catch(error){
   await page.screenshot({path:path.join(output,'role-'+account+'-failure.png')}).catch(()=>{});
   console.error('UX_ROLE_FAILURE '+account+' '+JSON.stringify(await page.evaluate(()=>({url:location.href,visibleView:[...document.querySelectorAll('.app-view')].find(e=>!e.hidden)?.dataset.view,dialogs:[...document.querySelectorAll('[role=dialog]')].filter(e=>e.getClientRects().length).map(e=>e.getAttribute('aria-labelledby')),unread:document.getElementById('home-discussion-unread')?.textContent})).catch(()=>null)));
   throw error;
  }finally{await context.close();}
 }
 assert.deepEqual(errors,[],'Browser page errors');console.log('UX_AUDIT_BROWSER_OK');
}finally{
 await writeFile(path.join(output,'results.json'),JSON.stringify({results,screenshots,errors,limitations:['Synthetic network delay, not live performance','Chromium emulation, not physical devices','No push or OTP delivery','No production access or deploy']},null,2));
 await browser.close();
}
