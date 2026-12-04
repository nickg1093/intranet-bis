// Real browser checks on disposable data only. No connection to the deployed app.
import assert from 'node:assert/strict';
import { mkdir,rm,mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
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
const {swapPolicy,swapPolicyHash,recordSwapConsent}=await import('../src/services/shift-swaps-privacy.service.js');
const insert=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,group_name) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,'captain','Test')");
const u=insert.run('SWBROWSER','Utente','Test','swap-browser@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
const other=insert.run('SWOTHER','Collega','Test','swap-other@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
for(const id of [u,other]){
 db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
 recordSwapConsent(id,'accept',swapPolicy.version,swapPolicyHash);
}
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
insertShift.run(u,'2026-12-17','CODICE PRIVATO XYZ','work','06:30','14:00',450,'Nota privata fuori catalogo');
insertShift.run(u,'2027-01-08','LAA3','work','18:00','00:20',380,'');
const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.SWAP_BROWSER_CHANNEL?{channel:process.env.SWAP_BROWSER_CHANNEL}:{})});
const output=path.resolve('work/shift-swaps-browser');await mkdir(output,{recursive:true});
async function mockShell(context){await context.route('**/api/**',async route=>{const pathname=new URL(route.request().url()).pathname;if(pathname==='/api/auth/reminders')return route.fulfill({json:{access:{hidden:true},discussion:{hidden:true}}});if(pathname.startsWith('/api/auth/')||pathname.startsWith('/api/privacy')||pathname.startsWith('/api/preferences')||pathname.startsWith('/api/shift-swaps')||pathname.startsWith('/api/shifts')||pathname.startsWith('/api/notifications'))return route.continue();return route.fulfill({status:503,json:{error:'Synthetic operational feed disabled'}});});}
async function refreshFromFocus(page){
 await page.bringToFront();
 await page.evaluate(()=>{const active=document.activeElement;if(active instanceof HTMLElement)active.blur();window.dispatchEvent(new Event('focus'));});
}
try{
 // Home/menu visibility: real authenticated identities, no external operational feeds.
 const navUser=insert.run('SWNAV','Navigation','Test','swap-nav@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
 const inspector=insert.run('SWINSPECT','Inspector','Test','swap-inspect@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
 db.prepare("UPDATE users SET professional_role='sailor' WHERE id=?").run(navUser);
 db.prepare("UPDATE users SET professional_role='inspector' WHERE id=?").run(inspector);
 for(const [matricola,allowed] of [['SWNAV',true],['SWINSPECT',false]]){
  const nav=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  try{
   assert.equal((await nav.request.post(base+'/api/auth/login',{data:{matricola,password:'Password!8'}})).status(),200);
   const session=(await nav.cookies()).find(cookie=>cookie.name==='auth_token');
   assert.ok(session&&session.expires>NativeDate.now()/1000,'Login must issue a non-expired browser session');
   const p=await nav.newPage();
   let swapCalls=0;p.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/shift-swaps')&&new URL(request.url()).pathname!=='/api/shift-swaps/activity')swapCalls++;});
   await p.route('**/api/**',async route=>{
    const url=new URL(route.request().url()),pathname=url.pathname;
    if(pathname==='/api/auth/reminders')return route.fulfill({json:{access:{hidden:true},discussion:{hidden:true}}});
    if(pathname.startsWith('/api/auth/')||pathname.startsWith('/api/privacy')||pathname.startsWith('/api/preferences')||pathname.startsWith('/api/shift-swaps')||pathname.startsWith('/api/shifts')||pathname.startsWith('/api/notifications'))return route.continue();
    return route.fulfill({status:503,json:{error:'Synthetic operational feed disabled'}});
   });
   const startupErrors=[];
   p.on('pageerror',error=>startupErrors.push('pageerror: '+error.message+' '+(error.stack||'')));
   p.on('console',message=>{if(message.type()==='error')startupErrors.push('console: '+message.text());});
   p.on('requestfailed',request=>startupErrors.push('requestfailed: '+new URL(request.url()).pathname+' '+request.failure()?.errorText));
   p.on('response',response=>{const pathname=new URL(response.url()).pathname;if((pathname.startsWith('/js/')||pathname==='/api/auth/me')&&response.status()>=400)startupErrors.push('response: '+response.status()+' '+pathname);});
   await p.goto(base+'/');
   try{await p.locator('#prof-mat').getByText(matricola,{exact:true}).waitFor({state:'attached'});}
   catch(error){console.error('STARTUP_DIAGNOSTICS',JSON.stringify({url:p.url(),errors:startupErrors,profile:await p.locator('#prof-mat').textContent({timeout:1000}).catch(()=>null)}));throw error;}
   if(allowed){
    const loadingChecks=await p.evaluate(async()=>{
     const {beginAction,beginLoading,withLoading,askConfirm}=await import('/js/ui-feedback.js');
     const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
     const visible=()=>!!document.querySelector('#ui-loading:not([hidden])');
     const label=()=>document.querySelector('#ui-loading-panel span,#ui-loading .ui-loading-panel span')?.textContent;
     const button=document.createElement('button');button.type='button';button.className='btn btn-primary';button.innerHTML='<span>Salva</span>';document.body.append(button);
     try{
      const child=button.firstChild,original=button.innerHTML;
      await withLoading('Rapido',async()=>{});await sleep(250);const noFlash=!visible();
      const end=beginAction(button,'Salvataggio di prova');
      const duplicateBlocked=beginAction(button)===null;
      await sleep(250);const preserved=button.firstChild===child&&button.innerHTML===original&&button.disabled&&button.getAttribute('aria-busy')==='true';
      const firstVisible=visible()&&label()==='Salvataggio di prova';
      const second=beginLoading('Seconda operazione');const nested=visible()&&label()==='Seconda operazione';
      second();const firstRestored=visible()&&label()==='Salvataggio di prova';
      const confirm=askConfirm('Conferma di prova');await sleep(250);const paused=!visible();
      document.querySelector('.ui-confirm .btn-secondary').click();const cancelled=!(await confirm);
      await sleep(250);const resumed=visible()&&label()==='Salvataggio di prova';
      end();end();const released=!visible()&&!button.disabled&&!button.hasAttribute('aria-busy')&&!button.dataset.pending&&button.firstChild===child;
      try{await withLoading('Errore di prova',async()=>{await sleep(250);throw Error('fixture');});}catch(error){if(error.message!=='fixture')throw error;}
      const errorReleased=!visible();
      return {noFlash,duplicateBlocked,preserved,firstVisible,nested,firstRestored,paused,cancelled,resumed,released,errorReleased};
     }finally{button.remove();}
    });
    for(const [check,passed] of Object.entries(loadingChecks))assert.equal(passed,true,'Shared loading: '+check);
    console.log('SHARED_LOADING_OK: '+JSON.stringify(loadingChecks));
    const noticeChecks=await p.evaluate(async()=>{
     const {showNotice}=await import('/js/ui-feedback.js');
     const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
     const current=()=>document.querySelector('#ui-notices .ui-notice');
     const message=()=>current()?.querySelector('span')?.textContent;
     const count=()=>document.querySelectorAll('#ui-notices .ui-notice').length;
     const first=showNotice('Prova copia','success',{context:'copy'});
     const duplicate=showNotice('Prova copia','success',{context:'copy'})===first;
     const warning=showNotice('Prova avviso','warning');
     const critical=showNotice('Prova critica','error',{critical:true});
     const single=count()===1&&message()==='Prova copia';
     const geometry=()=>{const r=current().getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;};
     const fits=geometry();
     await sleep(2350);const priority=count()===1&&message()==='Prova critica';
     await sleep(8200);const persistent=message()==='Prova critica';
     current().querySelector('button').click();await sleep(250);
     const queueRestored=message()==='Prova avviso'&&count()===1;
     warning();await sleep(250);const cleared=count()===0;
     const save=showNotice('Prova salvataggio');await sleep(1000);const saveVisible=message()==='Prova salvataggio';
     await sleep(2350);const saveExpired=count()===0;
     const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
     first();critical();save();
     return {duplicate,single,fits,priority,persistent,queueRestored,cleared,saveVisible,saveExpired};
    });
    for(const [check,passed] of Object.entries(noticeChecks))assert.equal(passed,true,'Shared notice: '+check);
    console.log('SHARED_NOTICE_OK: '+JSON.stringify(noticeChecks));
   }
   await p.locator('#btn-notifications').click();await p.locator('[data-notification-filter=system]').waitFor({state:'visible'});
   assert.equal(await p.locator('[data-notification-filter=admin]').isHidden(),true);
   await p.locator('[data-notification-filter=system]').click();
   await p.getByText('Nuovo centro notifiche',{exact:true}).waitFor();
   await p.locator('#notification-read-all').click();
   await p.locator('#notification-count').waitFor({state:'hidden'});
   assert.equal(await p.locator('#notification-items .notification-item[data-unread=true]').count(),0);
   await p.keyboard.press('Escape');await p.locator('#modal-notifications').waitFor({state:'hidden'});
   assert.equal(await p.locator('#btn-notifications').evaluate(e=>e===document.activeElement),true);
   assert.equal(await p.locator('#home-cambi').isVisible(),allowed);
   await p.locator('#nav-more summary').click();
   assert.equal(await p.locator('#btn-cambi').isVisible(),allowed);
   if(allowed){
    await p.evaluate(()=>{window.__navIdentity=document.querySelector('.top-nav');});
    await p.locator('#btn-cambi').click();await p.waitForURL(base+'/?view=cambi');assert.equal(await p.evaluate(()=>window.__navIdentity===document.querySelector('.top-nav')),true);assert.equal(await p.locator('.top-nav').count(),1);
    await p.locator('#swap-consent').waitFor({state:'visible'});
    assert.equal((await (await nav.request.get(base+'/api/shift-swaps/consent')).json()).state.choice,'unset');
    assert.equal((await nav.request.get(base+'/api/shift-swaps')).status(),403);
    await p.locator('#btn-back').click();await p.locator('#dashboard').waitFor({state:'visible'});assert.equal(await p.locator('#swap-view').isHidden(),true);
    await p.locator('#home-cambi').click();await p.waitForURL(base+'/?view=cambi');assert.equal(await p.evaluate(()=>window.__navIdentity===document.querySelector('.top-nav')),true);
    await p.locator('#swap-consent').waitFor({state:'visible'});
    await p.goBack();await p.locator('#dashboard').waitFor({state:'visible'});assert.equal(await p.locator('#swap-view').isHidden(),true);
    const callsAfterExit=swapCalls;await p.evaluate(()=>{window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));});await p.waitForTimeout(150);assert.equal(swapCalls,callsAfterExit,'Hidden Cambio must not request account or board data');assert.equal(await p.locator('#swap-consent').isHidden(),true);assert.equal(await p.locator('#swap-main').isHidden(),true);
   }else{
    await p.locator('#nav-more summary').click();await p.locator('#home-customize').click();
    assert.equal(await p.locator('.home-order-list [data-panel-id="cambi"]').count(),0);
    assert.equal((await nav.request.put(base+'/api/shift-swaps/consent',{data:{choice:'accept',version:swapPolicy.version,hash:swapPolicyHash}})).status(),403);
   }
  }finally{await nav.close();}
 }
 console.log('SWAP_HOME_NAV_OK: sailor/inspector visibility, two entry points and no automatic consent');
 for(const [width,theme] of [[320,'light'],[320,'dark'],[390,'light'],[430,'light'],[430,'dark'],[1280,'light'],[1280,'dark'],[390,'dark']]){
  const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,colorScheme:theme,isMobile:width<500,hasTouch:width<500});
  await context.addInitScript(({date,theme})=>{const Native=Date;globalThis.Date=class extends Native{constructor(...a){super(...(a.length?a:[date]));}static now(){return date;}};localStorage.removeItem('intranet.theme');},{date,theme});
  const response=await context.request.post(base+'/api/auth/login',{data:{matricola:'SWBROWSER',password:'Password!8'}});assert.equal(response.status(),200);
  await mockShell(context);
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);console.log('Viewport',width,theme);page.on('pageerror',e=>errors.push(e.message));
  async function openPrivacy(target=page){
   const menu=target.locator('#nav-more');if(!await menu.evaluate(e=>e.open))await menu.locator('summary').click();
   await target.locator('#nav-more-actions button[aria-label="Privacy e consensi"]').click();
   const panel=target.getByRole('dialog',{name:'Privacy e consensi',exact:true});await panel.waitFor();return panel;
  }
  async function auditPrivacy(panel,label){
   const geometry=await panel.evaluate(e=>{const box=e.getBoundingClientRect(),rows=[...e.querySelectorAll('.privacy-purpose-row')];return {count:rows.length,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,viewport:innerWidth,box:[box.left,box.right],rows:rows.map(r=>{const b=r.getBoundingClientRect();return {h:b.height,left:b.left,right:b.right,width:b.width,scroll:r.scrollWidth,client:r.clientWidth};})};});
   assert.ok(geometry.box[0]>=-1&&geometry.box[1]<=geometry.viewport+1&&geometry.scrollWidth<=geometry.clientWidth+1,label+' dialog overflow '+JSON.stringify(geometry));
   if(geometry.count){assert.ok(geometry.rows.every(r=>r.h>=44&&r.left>=geometry.box[0]&&r.right<=geometry.box[1]+1&&r.scroll<=r.client+1),label+' row clipping '+JSON.stringify(geometry));assert.ok(geometry.rows.every(r=>Math.abs(r.width-geometry.rows[0].width)<2),label+' row alignment');}
   await page.screenshot({path:path.join(output,width+'-'+theme+'-'+label+'.png')});
  }
  const audit=async label=>{
   if(await page.locator('#swap-roster-modes').isVisible()){const sizes=await page.locator('#swap-roster-modes').evaluate(e=>({group:e.getBoundingClientRect().height,buttons:[...e.querySelectorAll('button')].map(b=>({h:b.getBoundingClientRect().height,w:b.getBoundingClientRect().width,top:b.getBoundingClientRect().top}))}));assert.ok(sizes.group<=60&&sizes.buttons.every(b=>b.h>=44&&b.h<=52&&Math.abs(b.w-sizes.buttons[0].w)<2&&Math.abs(b.top-sizes.buttons[0].top)<1),label+' roster selector geometry '+JSON.stringify(sizes));}
   const layout=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,unnamed:[...document.querySelectorAll('#swap-view button,#swap-view input:not([type=hidden]),#swap-view select,[id^=swap-][role=dialog] button,.modal-overlay[id^=swap-] button')].filter(n=>n.getClientRects().length&&!n.disabled&&!n.getAttribute('aria-label')&&!n.getAttribute('aria-labelledby')&&!n.textContent.trim()&&!n.labels?.length).map(n=>n.id),icons:document.querySelectorAll('svg use').length}));
   assert.ok(layout.scroll<=layout.w+1,label+' horizontal overflow '+JSON.stringify(layout));assert.deepEqual(layout.unnamed,[],label+' unnamed controls');assert.ok(layout.icons>10);
   const iconAudit=await page.evaluate(async()=>{const response=await fetch('/icons/sprite.svg');const xml=new DOMParser().parseFromString(await response.text(),'image/svg+xml');const known=new Set([...xml.querySelectorAll('symbol[id]')].map(e=>e.id));const uses=[...document.querySelectorAll('#swap-view svg use,[id^=swap-][role=dialog] svg use,.modal-overlay[id^=swap-] svg use')];return {invalid:uses.filter(e=>!known.has(e.getAttribute('href')?.split('#')[1])).map(e=>e.getAttribute('href')),empty:uses.filter(e=>e.closest('svg').getClientRects().length&&getComputedStyle(e.closest('svg')).visibility!=='hidden').flatMap(e=>{try{const b=e.getBBox();return b.width>0&&b.height>0?[]:[e.getAttribute('href')];}catch{return [e.getAttribute('href')];}})};});
   assert.deepEqual(iconAudit.invalid,[],label+' missing SVG symbols');assert.deepEqual(iconAudit.empty,[],label+' empty rendered SVGs');
   const geometry=await page.evaluate(()=>{const v=document.querySelector('#swap-view'),heading=v.querySelector('.swap-heading'),toolbar=document.querySelector('#view-toolbar'),main=document.querySelector('#swap-main'),nav=v.querySelector('.swap-navigation');return {display:getComputedStyle(v).display,top:v.getBoundingClientRect().top,headingTop:heading.getBoundingClientRect().top,toolbarBottom:toolbar.getBoundingClientRect().bottom,left:v.getBoundingClientRect().left,toolbarLeft:toolbar.getBoundingClientRect().left,navTop:nav.getBoundingClientRect().top,mainTop:main.getBoundingClientRect().top,navVisible:nav.getClientRects().length>0,hasShared:v.classList.contains('card')&&v.classList.contains('surface')};});
   assert.equal(geometry.display,'block');assert.ok(geometry.hasShared);assert.ok(Math.abs(geometry.left-geometry.toolbarLeft)<=2,label+' inconsistent view margin');assert.ok(geometry.headingTop-geometry.top<=4,label+' displaced heading');if(label==='board'&&geometry.navVisible)assert.ok(geometry.navTop-geometry.mainTop<180,label+' vertically displaced navigation');
   const brokenTabs=await page.evaluate(()=>[...document.querySelectorAll('.swap-tabs [role=tab]:not(#swap-tab-mine) span')].filter(e=>e.getClientRects().length).flatMap(e=>{const r=document.createRange();r.selectNodeContents(e);const rects=[...r.getClientRects()],b=e.closest('button').getBoundingClientRect();return rects.length!==1||rects.some(x=>x.left<b.left-1||x.right>b.right+1)?[e.textContent]:[];}));assert.deepEqual(brokenTabs,[],label+' fragmented tab labels');
   assert.ok(await page.locator('#ui-notices .ui-notice').count()<=1,label+' stacked notices');
   const issues=await page.evaluate(()=>{const parse=s=>{const m=s.match(/^rgba?\(([^)]+)\)$/);return m?m[1].split(',').map(Number):null;};const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);const background=e=>{for(let p=e;p;p=p.parentElement){const c=parse(getComputedStyle(p).backgroundColor);if(c&&(c[3]===undefined||c[3]>=.999))return c;}return null;};return [...document.querySelectorAll('#view-title,.swap-item h3,.swap-menu-trigger,.swap-menu-option:not(:disabled),.swap-roster-cell,#swap-review-title,#swap-history-status,.swap-tabs button')].filter(e=>e.getClientRects().length&&!e.disabled&&e.textContent.trim()).flatMap(e=>{const fg=parse(getComputedStyle(e).color),bg=background(e);if(!fg||!bg||(fg[3]!==undefined&&fg[3]<.999))return [];const a=lum(fg),b=lum(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);return ratio<4.5?[{text:e.textContent.trim().slice(0,45),ratio:Math.round(ratio*100)/100,fg,bg}]:[];});});
   assert.deepEqual(issues,[],label+' low contrast on sampled controls');
   await page.screenshot({path:path.join(output,width+'-'+theme+'-'+label+'.png'),fullPage:!(await page.locator('.modal-overlay:not([hidden])').count())});
  };
  await page.goto(base+'/cambi');await page.locator('#swap-main').waitFor({state:'visible'});await page.locator('#swap-new').waitFor({state:'visible'});assert.equal(await page.locator('.swap-section-actions').count(),0);assert.equal(await page.locator('#swap-refresh').isHidden(),true);assert.equal(await page.locator('#swap-settings').isVisible(),true);await audit('board');
  const privacyPanel=await openPrivacy();
  for(const key of ['calendar','shift_swaps','shift_swap_roster'])assert.equal(await privacyPanel.locator('[data-privacy-purpose="'+key+'"]').count(),1);
  assert.match(await privacyPanel.locator('[data-privacy-purpose="shift_swaps"]').innerText(),/Attivo/);
  assert.equal(await privacyPanel.locator('[data-privacy-swap-preferences]').count(),1);
  await auditPrivacy(privacyPanel,'privacy-central');await privacyPanel.locator('[data-privacy-purpose="shift_swaps"]').click();
  const consentPanel=page.locator('.privacy-screen [role=dialog]');await consentPanel.waitFor();assert.match(await consentPanel.innerText(),/Cambi turno|Cambi Turno/);assert.equal(await consentPanel.getByRole('button',{name:'Revoca e cancella i dati della funzione',exact:true}).count(),1);await consentPanel.getByRole('button',{name:'Chiudi',exact:true}).click();
  console.log('PRIVACY_LAYOUT_OK',width,theme);
  const goals=await page.locator('#swap-goals').evaluate(e=>{const [a,b]=[...e.querySelectorAll('button')].map(x=>x.getBoundingClientRect());return {widths:[a.width,b.width],heights:[a.height,b.height],top:Math.abs(a.top-b.top)};});assert.ok(Math.abs(goals.widths[0]-goals.widths[1])<2&&Math.abs(goals.heights[0]-goals.heights[1])<2&&goals.top<1&&goals.heights.every(h=>h>=44&&h<=92),'Goal geometry '+JSON.stringify(goals));await page.locator('#swap-new-rest').click();assert.equal(await page.locator('#swap-mode').inputValue(),'rest');assert.equal(await page.locator('#swap-search').evaluate(e=>e.classList.contains('btn-primary')),true);await audit('goal-rest');await page.locator('#swap-cancel-bottom').click();await page.locator('#swap-tab-board').focus();await page.keyboard.press('End');assert.equal(await page.locator('#swap-tab-mine').getAttribute('aria-selected'),'true');assert.equal(await page.locator('#swap-tab-mine').evaluate(e=>e===document.activeElement),true);assert.equal(await page.locator('#swap-history-toggle').count(),0);await page.locator('#swap-practice-tabs [data-practice=closed]').click();await page.locator('#swap-practice-tabs [data-practice=closed][aria-pressed=true]').waitFor();await page.getByText('Nessuna pratica conclusa.',{exact:true}).waitFor();await audit('history-empty');await page.locator('#swap-tab-mine').focus();await page.keyboard.press('ArrowLeft');assert.equal(await page.locator('#swap-tab-roster').getAttribute('aria-selected'),'true');await audit('roster-tab');
  await page.locator('#swap-roster-filters summary').click();
  const filterGeometry=await page.locator('.swap-roster-filter-grid').evaluate(e=>{const inputs=[...e.querySelectorAll('input')].map(x=>x.getBoundingClientRect());return {heights:inputs.map(x=>x.height),rows:[Math.abs(inputs[0].top-inputs[1].top),Math.abs(inputs[2].top-inputs[3].top)]};});
  assert.ok(filterGeometry.heights.every(h=>Math.abs(h-44)<2)&&filterGeometry.rows.every(d=>d<2),'Roster filters '+width+' '+theme+' '+JSON.stringify(filterGeometry));
  await audit('roster-filters');await page.locator('#swap-roster-filters summary').click();console.log('ROSTER_CONTROLS_OK',width,theme,JSON.stringify(filterGeometry));
  await page.locator('#swap-tab-roster').focus();await page.keyboard.press('Home');await page.locator('#swap-new').click();
  if(width===320&&theme==='light'){
   await page.locator('#swap-cancel-bottom').click();await page.goto(base+'/?view=turni');
   await page.locator('#shift-calendar [data-date="2026-12-14"] .shift-chip').click();
   await page.locator('#shift-preview-edit').click();assert.equal(await page.locator('#shift-kind').inputValue(),'vacation');assert.equal(await page.locator('#shift-kind option[value=vacation]').textContent(),'Ferie');
   await page.locator('#shift-cancel').click();await page.locator('#shift-tab-summary').click();
   await page.locator('#shift-summary [data-summary-key=vacation_days]').waitFor();assert.match(await page.locator('#shift-summary [data-summary-key=vacation_days]').innerText(),/2/);
   await page.locator('#shift-tab-calendar').click();await page.locator('#shift-calendar [data-date="2026-12-08"] .shift-chip').click();await page.locator('#shift-preview-swap-offer').click();await page.waitForURL(base+'/?view=cambi');await page.waitForFunction(()=>document.getElementById('swap-code').value==='LAA1'&&document.getElementById('swap-use-calendar').checked);assert.equal(await page.locator('#swap-from').inputValue(),'08/12/2026');assert.equal(await page.locator('#swap-offer-start').inputValue(),'06:15');await page.locator('#swap-cancel-bottom').click();
   await page.goto(base+'/?view=turni');await page.locator('#shift-calendar [data-date="2026-12-19"] .shift-chip').click();await page.locator('#shift-preview-swap-search').click();await page.locator('#swap-calendar-modal').waitFor({state:'visible'});assert.equal(await page.locator('#swap-mode').inputValue(),'rest');assert.equal(await page.locator('#swap-wanted-from').inputValue(),'19/12/2026');await page.locator('#swap-calendar-items button').filter({hasText:'08/12/2026 · LAA1'}).click();assert.equal(await page.locator('#swap-wanted-from').inputValue(),'19/12/2026');assert.equal(await page.locator('#swap-from').inputValue(),'08/12/2026');await page.locator('#swap-cancel-bottom').click();await page.locator('#swap-new').click();
  }
  assert.equal(await page.locator('#swap-from').inputValue(),'05/12/2026');
  await page.locator('#swap-from-wrap .shift-picker-trigger').click();await page.getByRole('button',{name:'06/12/2026',exact:true}).click();assert.equal(await page.locator('#swap-from').inputValue(),'06/12/2026');
  await page.locator('#swap-code-toggle').click();await page.locator('#swap-code-options [role=option]').first().waitFor();
  assert.ok(await page.locator('#swap-code-options [role=option]').count()>10);
  await audit('catalog');await page.keyboard.press('Escape');assert.equal(await page.locator('#swap-code-options').isHidden(),true);assert.equal(await page.locator('#swap-code').evaluate(e=>e===document.activeElement),true);
  await page.locator('#swap-code').fill('LAA2');await page.locator('#swap-code-options [role=option]').filter({hasText:'LAA2'}).click();
  assert.equal(await page.locator('#swap-offer-start').inputValue(),'10:15');assert.equal(await page.locator('#swap-offer-paid').inputValue(),'07:25');
  await audit('manual');
  await page.locator('#swap-code').fill('NONESISTENTE');await page.getByRole('button',{name:'Turno non in elenco? Inseriscilo manualmente',exact:true}).click();assert.equal(await page.locator('#swap-manual').isChecked(),true);await page.locator('#swap-manual-start').fill('22:00');await page.locator('#swap-manual-end').fill('04:30');await page.locator('#swap-manual-paid').fill('06:31');await page.locator('#swap-manual-declare').check();await page.locator('#swap-submit').click();await page.locator('#swap-form-error').getByText(/Verifica orari/).waitFor();await page.locator('#swap-manual-paid').fill('06:30');assert.equal(await page.locator('#swap-manual-declare').isChecked(),false);await page.locator('#swap-manual-paid').press('Tab');await page.locator('#swap-manual-declare').check();await page.locator('#swap-submit').click();try{await page.locator('#swap-review-modal').waitFor({state:'visible'});}catch(e){console.error('MANUAL_ENTRY_DIAGNOSTIC',await page.locator('#swap-form-error').innerText(),await page.locator('#swap-manual-declare').isChecked(),await page.locator('#swap-manual-paid').inputValue());throw e;}assert.match(await page.locator('#swap-review-data').innerText(),/22:00–04:30/);assert.match(await page.locator('#swap-review-data').innerText(),/assegnazione dichiarata/);assert.match(await page.locator('#swap-review-data').innerText(),/Non determinabili/);await audit('manual-outside');assert.equal(await page.locator('#swap-review-modal').evaluate(e=>e.contains(document.activeElement)),true);await page.keyboard.press('Shift+Tab');assert.equal(await page.locator('#swap-review-modal').evaluate(e=>e.contains(document.activeElement)),true);await page.keyboard.press('Escape');assert.equal(await page.locator('#swap-review-modal').isHidden(),true);await page.locator('#swap-manual').uncheck();
  await page.locator('#swap-wanted-advanced summary').click();await page.locator('#swap-start-wrap .shift-picker-trigger').click();await page.locator('#picker-swap-start').getByRole('button',{name:'06',exact:true}).first().click();await page.locator('#picker-swap-start').getByRole('button',{name:'Imposta 06:00'}).click();assert.equal(await page.locator('#swap-start').inputValue(),'06:00');
  await page.locator('#swap-load-calendar').click();await page.locator('#swap-calendar-items button').first().waitFor();
  assert.ok((await page.locator('#swap-calendar-items').innerText()).includes('08/12/2026'));
  assert.ok(!(await page.locator('#swap-calendar-items').innerText()).includes('Ferie'));
  assert.ok(!(await page.locator('#swap-calendar-items').innerText()).includes('Nota privata'));
  await audit('calendar');
  await page.locator('#swap-calendar-next').click();await page.locator('#swap-calendar-items button').filter({hasText:'08/01/2027'}).waitFor();
  await page.locator('#swap-calendar-prev').click();await page.locator('#swap-calendar-items button').filter({hasText:'17/12/2026'}).waitFor();
  assert.doesNotMatch(await page.locator('#swap-calendar-items').innerText(),/CODICE PRIVATO XYZ|Nota privata/);
  await page.locator('#swap-calendar-items button').filter({hasText:'17/12/2026'}).click();
  assert.equal(await page.locator('#swap-code').inputValue(),'FUORI CATALOGO');assert.equal(await page.locator('#swap-offer-start').inputValue(),'06:30');assert.equal(await page.locator('#swap-offer-paid').inputValue(),'07:30');
  await page.locator('#swap-submit').click();await page.locator('#swap-review-modal').waitFor({state:'visible'});assert.match(await page.locator('#swap-review-data').innerText(),/Non determinabili/);assert.doesNotMatch(await page.locator('#swap-review-data').innerText(),/CODICE PRIVATO XYZ|Nota privata/);await audit('outside-catalog');await page.locator('#swap-review-cancel').click();
  await page.locator('#swap-load-calendar').click();await page.locator('#swap-calendar-items button').filter({hasText:'08/12/2026'}).click();
  assert.equal(await page.locator('#swap-from').inputValue(),'08/12/2026');assert.equal(await page.locator('#swap-code').inputValue(),'LAA1');assert.equal(await page.locator('#swap-offer-start').inputValue(),'06:15');assert.equal(await page.locator('#swap-use-calendar').isChecked(),true);
  await page.locator('#swap-submit').click();await page.locator('#swap-review-modal').waitFor({state:'visible'});
  assert.match(await page.locator('#swap-review-data').innerText(),/06:15–12:45/);await audit('review');
  await page.locator('#swap-review-cancel').click();assert.equal(await page.locator('#swap-code').inputValue(),'LAA1');
  await page.locator('#swap-mode-trigger').click();await page.locator('#swap-mode-options [role=option]').filter({hasText:'Cambio riposo'}).click();await page.locator('#swap-wanted-from').fill('12/12/2026');await page.locator('#swap-rest-extra-date').fill('13/12/2026');await page.locator('#swap-rest-extra-add').click();await page.locator('#swap-rest-alternatives').getByText('13/12/2026',{exact:true}).waitFor();await audit('alternative-rest');await page.locator('#swap-rest-alternatives button').click();assert.equal(await page.locator('#swap-rest-alternatives button').count(),0);await page.locator('#swap-mode-trigger').click();await page.locator('#swap-mode-options [role=option]').filter({hasText:'Cambio turno'}).click();
  if(width===390&&theme==='dark'){
   await page.locator('#swap-draft-save').click();await page.locator('#swap-draft-panel').waitFor({state:'visible'});
   assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_requests WHERE owner_id=?').get(u).n,0);
   await audit('private-draft');
   await page.locator('#btn-theme').click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
   await page.locator('#btn-theme').click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
   const draftDevice=await browser.newContext({viewport:{width:430,height:844},colorScheme:'light'});await mockShell(draftDevice);
   try{
    assert.equal((await draftDevice.request.post(base+'/api/auth/login',{data:{matricola:'SWBROWSER',password:'Password!8'}})).status(),200);
    const draftPage=await draftDevice.newPage();
    await draftPage.goto(base+'/cambi');await draftPage.locator('#swap-draft-panel').waitFor({state:'visible'});
    assert.equal(await draftPage.locator('html').getAttribute('data-theme'),'dark');
    assert.equal(await draftPage.evaluate(()=>localStorage.getItem('intranet.theme')),null);
    await draftPage.locator('#swap-draft-resume').click();await draftPage.locator('#swap-editor').waitFor({state:'visible'});
    assert.equal(await draftPage.locator('#swap-code').inputValue(),'LAA1');
    assert.equal(await draftPage.locator('#swap-from').inputValue(),'08/12/2026');
    assert.equal(await draftPage.locator('#swap-use-calendar').isChecked(),true);
    assert.equal(await draftPage.locator('#swap-review-modal').isHidden(),true);
    await draftPage.locator('#swap-cancel-bottom').click();await draftPage.locator('#swap-draft-panel').waitFor({state:'visible'});
   }finally{await draftDevice.close();}
   await page.bringToFront();
   await page.locator('#swap-draft-resume').click();await page.locator('#swap-editor').waitFor({state:'visible'});
   await page.locator('#swap-submit').click();
   // Simulate a response lost after the server committed the request.
   await page.route('**/api/shift-swaps/requests',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    const response=await route.fetch();assert.equal(response.status(),200);
    await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Simulated persistence response loss'})});
   },{times:1});
   await page.locator('#swap-review-confirm').click();
   await page.locator('#swap-review-error').getByText(/Salvataggio non confermato/).waitFor();
   await page.locator('#swap-review-confirm').click();await page.locator('#swap-board-view').waitFor({state:'visible'});
   assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_requests WHERE owner_id=?').get(u).n,1);assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_drafts WHERE user_id=?').get(u).n,0);await page.locator('#swap-draft-panel').waitFor({state:'hidden'});await page.locator('#swap-list').getByText('Cambio turno · LAA1 · Arancio',{exact:true}).waitFor();await audit('published');await page.locator('#swap-practice-tabs [data-practice=active]').click();await page.locator('#swap-practice-tabs [data-practice=active][aria-pressed=true]').waitFor();await page.locator('#swap-recent-list').getByText('Cambio turno · LAA1 · Arancio',{exact:true}).waitFor();await page.locator('#ui-loading').waitFor({state:'hidden'});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await audit('practice-active');
   await page.getByRole('button',{name:'Modifica richiesta',exact:true}).click();assert.equal(await page.locator('#swap-from').inputValue(),'08/12/2026');assert.equal(await page.locator('#swap-code').inputValue(),'LAA1');
   if(!await page.locator('#swap-wanted-advanced').evaluate(e=>e.open))await page.locator('#swap-wanted-advanced summary').click();await page.locator('#swap-start').fill('');await page.locator('#swap-start-before').fill('');await page.locator('#swap-end').fill('');
   await page.locator('#swap-submit').click();await page.locator('#swap-review-modal').waitFor({state:'visible'});await audit('edit-request');await page.locator('#swap-review-confirm').click();await page.getByRole('button',{name:'Modifica richiesta',exact:true}).waitFor();assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_edits').get().n,1);assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_requests WHERE owner_id=?').get(u).n,1);
   const peer=await browser.newContext({viewport:{width:390,height:844},colorScheme:'dark'});await mockShell(peer);
   await peer.addInitScript(({date})=>{const Native=Date;globalThis.Date=class extends Native{constructor(...a){super(...(a.length?a:[date]));}static now(){return date;}};localStorage.setItem('intranet.theme','dark');},{date});
   const p2=await peer.newPage();p2.on('pageerror',e=>errors.push('peer: '+e.message));
   const link=db.prepare('SELECT id FROM shift_swap_requests WHERE owner_id=?').get(u).id;
   await p2.goto(base+'/cambi?richiesta='+link);await p2.waitForURL(/login\.html/);await p2.locator('#login-matricola').fill('SWOTHER');await p2.locator('#login-password').fill('Password!8');await p2.locator('#form-login [type=submit]').click();await p2.waitForURL(base+'/?view=cambi&richiesta='+link);await p2.getByText('Richiesta condivisa',{exact:true}).waitFor();await p2.locator('#swap-new').click();await p2.locator('#swap-from').fill('08/12/2026');
   assert.equal(await p2.locator('#swap-from').inputValue(),'08/12/2026');
   await p2.locator('#swap-code').fill('LAA2');await p2.locator('#swap-code-options [role=option]').filter({hasText:'LAA2'}).click();
   await p2.locator('#swap-search').click();await p2.locator('#swap-search-results').getByRole('button',{name:'Controlla proposta',exact:true}).click();await p2.locator('#swap-review-modal').waitFor({state:'visible'});assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_proposals').get().n,0);assert.match(await p2.locator('#swap-review-comparison').innerText(),/Ore retribuite/);
   const consentFlag=p2.locator('#swap-review-comparison label.shift-extra-flag');await consentFlag.locator('input').check();
   const flag=await consentFlag.evaluate(e=>{const box=e.getBoundingClientRect(),input=e.querySelector('input').getBoundingClientRect(),label=e.querySelector('span').getBoundingClientRect();return {height:box.height,width:input.width,inputHeight:input.height,delta:Math.abs(input.top-label.top),gap:label.left-input.right};});
   assert.ok(flag.height>=44&&Math.abs(flag.width-18)<1&&Math.abs(flag.inputHeight-18)<1&&flag.delta<=3&&flag.gap>=8,JSON.stringify(flag));
   await p2.screenshot({path:path.join(output,'390-dark-peer-proposal.png')});await p2.locator('#swap-review-confirm').click();
   await p2.locator('#swap-list').getByText('Proposta in attesa',{exact:true}).waitFor();
   await refreshFromFocus(page);
   await page.locator('#notification-count').waitFor({state:'visible'});
   await page.locator('#btn-notifications').click();
   await page.locator('#modal-notifications').waitFor({state:'visible'});
   await page.locator('[data-notification-filter=swaps]').click();
   const notice=page.locator('#notification-items .notification-item').filter({hasText:'Proposta di cambio ricevuta'});await notice.waitFor();
   assert.equal(await notice.getAttribute('data-unread'),'true');assert.ok((await notice.boundingBox()).height>=76);
   const overflow=await page.locator('#notification-items').evaluate(host=>[...host.querySelectorAll('.notification-item')].flatMap(card=>{const rect=card.getBoundingClientRect();return [...card.querySelectorAll('.notification-item-content>*')].flatMap(child=>{const b=child.getBoundingClientRect();return b.top<rect.top-1||b.bottom>rect.bottom+1||b.right>rect.right+1?[child.textContent]:[];});}));assert.deepEqual(overflow,[],'Notification text must stay inside its card');
   await page.screenshot({path:path.join(output,'390-dark-notifications.png')});
   await page.route('**/api/shift-swaps/proposals/*',async route=>{if(route.request().method()==='GET'){await new Promise(r=>setTimeout(r,500));await route.continue();}else await route.continue();},{times:1});await notice.click();await page.locator('#ui-loading').waitFor({state:'visible'});await page.locator('#modal-notifications').waitFor({state:'hidden'});await page.locator('#ui-loading').waitFor({state:'hidden'});
   await page.getByRole('button',{name:'Controlla proposta',exact:true}).click();
   await page.locator('#swap-review-modal').waitFor({state:'visible'});assert.match(await page.locator('#swap-review-comparison').innerText(),/Ore retribuite/);await audit('acceptance');
   await page.locator('#swap-review-confirm').click();await page.locator('#swap-review-modal').waitFor({state:'hidden'});await page.locator('#swap-recent-list [data-proposal-id]').filter({has:page.getByRole('heading',{name:/^(Annuncio · )?Accordo tra colleghi$/})}).first().waitFor({state:'visible'});await page.locator('#ui-loading').waitFor({state:'hidden'});
   await page.getByRole('button',{name:'Prepara email all’ufficio',exact:true}).click();
   await page.locator('#swap-review-mail-link').waitFor({state:'visible'});
   const href=await page.locator('#swap-review-mail-link').getAttribute('href'),mail=new URL(href);
   assert.equal(mail.protocol,'mailto:');assert.equal(mail.pathname,'cambioturno@alilaguna.it');
   assert.equal(mail.searchParams.get('cc'),'swap-other@example.invalid');assert.match(mail.searchParams.get('subject'),/08\/12\/2026/);
   assert.match(mail.searchParams.get('body'),/LAA1/);assert.match(mail.searchParams.get('body'),/LAA2/);
   assert.doesNotMatch(mail.searchParams.get('body'),/Nota privata/);assert.ok(href.includes('%0D%0A'));
   assert.equal(await page.locator('#swap-review-confirm').isHidden(),true);
   const mailGeometry=await page.locator('#swap-review-mail-link').boundingBox();assert.ok(mailGeometry.height>=44);
   await page.screenshot({path:path.join(output,'390-dark-mail-draft.png')});
   // The operating system's native mail handler is not available in headless CI.
   await page.locator('#swap-review-mail-link').evaluate(e=>e.addEventListener('click',event=>event.preventDefault(),{once:true}));
   await page.locator('#swap-review-mail-link').click();await page.locator('#swap-review-modal').waitFor({state:'hidden'});
   assert.equal(await page.locator('#swap-review-mail-link').getAttribute('href'),null);
   await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
   await page.bringToFront();const copyAction=page.getByRole('button',{name:'Copia riepilogo',exact:true,includeHidden:true});if(!await copyAction.isVisible())await page.locator('.swap-secondary-actions summary').first().click();await copyAction.click();
   await page.waitForFunction(()=>[...document.querySelectorAll('.ui-notice')].some(n=>n.textContent.includes('Riepilogo copiato'))||document.querySelector('.swap-copy-text'));
   assert.equal(await page.getByRole('button',{name:'Autorizzazione ricevuta',exact:true}).count(),0);
   assert.equal(await page.getByRole('button',{name:'Esito negativo',exact:true}).count(),0);
   const readMonth=async ctx=>{const response=await ctx.request.get(base+'/api/shifts?from=2026-12-01&to=2026-12-31&detail=1');assert.equal(response.status(),200);return response.json();};
   const beforeOwn=await readMonth(context),beforePeer=await readMonth(peer);
   const mailAction=page.getByRole('button',{name:'Mail inviata',exact:true,includeHidden:true});if(!await mailAction.isVisible())await page.locator('.swap-secondary-actions summary').first().click();await mailAction.click();
   await page.getByRole('alertdialog').waitFor({state:'visible'});
   await page.waitForTimeout(500);
   assert.equal(await page.locator('#ui-loading').isVisible(),false,'Loading must not obstruct confirmation');
   await page.getByRole('alertdialog').getByRole('button',{name:'Mail inviata',exact:true}).click();
   await page.locator('#swap-review-modal').waitFor({state:'visible'});assert.match(await page.locator('#swap-review-data').innerText(),/LAA1 → LAA2/);await page.locator('#swap-calendar-extras-auto').uncheck();await page.locator('[data-swap-extra="meal"]').uncheck();await page.waitForFunction(()=>!document.getElementById('swap-review-confirm').disabled);assert.match(await page.locator('#swap-review-comparison').innerText(),/Riepilogo mensile del mio calendario/);await audit('calendar-update');
   await page.locator('#swap-review-confirm').click();await page.getByText('Calendario personale aggiornato.',{exact:true}).first().waitFor();
   assert.equal(db.prepare("SELECT code FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-08'").get(u).code,'LAA2');
   await refreshFromFocus(p2);await p2.locator('[data-practice=todo]').click();await p2.getByRole('button',{name:'Controlla e aggiorna calendario',exact:true}).click();await p2.locator('#swap-review-modal').waitFor({state:'visible'});assert.match(await p2.locator('#swap-review-data').innerText(),/LAA2 → LAA1/);await p2.locator('#swap-review-confirm').click();await p2.getByText('Calendario personale aggiornato.',{exact:true}).first().waitFor();assert.equal(db.prepare("SELECT code FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-08'").get(other).code,'LAA1');
   const afterOwn=await readMonth(context),afterPeer=await readMonth(peer);
   assert.equal(afterOwn.totals.paid_total-beforeOwn.totals.paid_total,55,'Owner paid minutes delta');
   assert.equal(afterPeer.totals.paid_total-beforePeer.totals.paid_total,-55,'Peer paid minutes delta');
   assert.equal(afterOwn.totals.worked_actual-beforeOwn.totals.worked_actual,85,'Owner actual minutes delta');
   assert.equal(afterPeer.totals.worked_actual-beforePeer.totals.worked_actual,-85,'Peer actual minutes delta');
   const ownShift=afterOwn.items.find(item=>item.shift_date==='2026-12-08'&&item.kind==='work');
   assert.equal(ownShift.paid_minutes,445);assert.equal(ownShift.extras.meal,0);assert.equal(ownShift.extras_auto,false);
   assert.equal(ownShift.note,'Nota privata da non mostrare');
   for(const [ctx,monthly] of [[context,afterOwn],[peer,afterPeer]]){
    const annualResponse=await ctx.request.get(base+'/api/shifts/annual?year=2026');assert.equal(annualResponse.status(),200);
    const annual=await annualResponse.json(),december=annual.months.find(item=>item.date==='2026-12-01');
    assert.deepEqual(december.totals,monthly.totals,'Monthly and annual December summaries must agree');
   }
   console.log('SWAP_CALENDAR_RECONCILIATION_OK: paid and actual minutes, private allowance override, notes, monthly/annual totals');
   await p2.locator('#swap-tab-roster').click();await p2.locator('#swap-roster-accept').waitFor({state:'visible'});
   assert.equal(await p2.locator('#swap-roster-state').textContent(),'Non attiva');
   assert.equal(await p2.locator('#swap-roster-range-from,#swap-roster-share-date,#swap-auto-preview').count(),0);
   const peerPrivacy=await openPrivacy(p2);await peerPrivacy.locator('[data-privacy-purpose="shift_swap_roster"]').click();
   const peerPolicy=p2.locator('.privacy-screen [role=dialog]');await peerPolicy.waitFor();await peerPolicy.getByRole('button',{name:'Presto il consenso',exact:true}).click();await peerPolicy.waitFor({state:'hidden'});
   console.log('PRIVACY_ROSTER_ACCEPT_OK');
   await p2.locator('#swap-roster-state').getByText('Attiva',{exact:true}).waitFor();
   assert.equal(await p2.locator('#swap-roster-accept').isHidden(),true);
   assert.equal(await p2.locator('#swap-roster-revoke').isVisible(),true);
   const peerShares=(await (await peer.request.get(base+'/api/shift-swaps/roster/state')).json()).mine;
   assert.ok(peerShares.some(s=>s.date==='2026-12-11'&&s.offer.kind==='work'));
   assert.ok(peerShares.some(s=>s.date==='2026-12-12'&&s.offer.kind==='comp_rest'));
   assert.ok(!peerShares.some(s=>s.date==='2026-12-13'));
   const freshRosterDevice=await browser.newContext();await mockShell(freshRosterDevice);
   try{
    await freshRosterDevice.addCookies(await peer.cookies());
    const freshRosterPage=await freshRosterDevice.newPage();await freshRosterPage.goto(base+'/cambi');
    await freshRosterPage.locator('#swap-main').waitFor({state:'visible'});await freshRosterPage.locator('#swap-tab-roster').click();
    await freshRosterPage.locator('#swap-roster-state').getByText('Attiva',{exact:true}).waitFor();
    assert.equal(await freshRosterPage.locator('#swap-roster-revoke').isVisible(),true);
   }finally{await freshRosterDevice.close();}
   await page.locator('#swap-tab-roster').click();await page.locator('#swap-roster-date').fill('11/12/2026');await page.locator('#swap-roster-date').dispatchEvent('change');await page.getByRole('button',{name:'Proponi cambio',exact:true}).waitFor();assert.doesNotMatch(await page.locator('#swap-roster-results').innerText(),/Nota collega privata/);await audit('roster');
   await page.locator('[data-roster-mode=week]').click();assert.equal(await page.locator('[data-roster-mode=week]').getAttribute('aria-pressed'),'true');await page.locator('.swap-roster-table').waitFor();assert.equal(await page.locator('.swap-roster-table thead th').count(),8);assert.equal(await page.locator('.swap-roster-cell').count(),1);assert.equal(await page.locator('.swap-roster-comp').count(),1);assert.doesNotMatch(await page.locator('.swap-roster-table').innerText(),/Malattia|Nota/);await audit('roster-week');
   await page.locator('[data-roster-mode=month]').click();assert.equal(await page.locator('[data-roster-mode=month]').getAttribute('aria-pressed'),'true');await page.locator('.swap-roster-table').waitFor();assert.equal(await page.locator('.swap-roster-table thead th').count(),28);assert.equal(await page.locator('.swap-roster-comp').count(),1);await audit('roster-month');assert.equal(await page.locator('#swap-roster-search').isHidden(),true);assert.equal(await page.evaluate(()=>localStorage.getItem('ali.swap.roster.mode')),'month');
   assert.equal(await page.locator('#swap-roster-date-wrap').isHidden(),true);assert.equal(await page.locator('#swap-roster-month-wrap').isVisible(),true);assert.equal(await page.locator('#swap-roster-month').inputValue(),'2026-12-01');
   await page.locator('#swap-roster-filters summary').click();await page.locator('#swap-roster-start').fill('06:00');
   await page.waitForFunction(()=>document.getElementById('swap-roster-filter-count').textContent==='1'&&!document.getElementById('swap-roster-filter-count').hidden);await page.waitForFunction(()=>document.querySelectorAll('.swap-roster-match .swap-match-icon').length===2);assert.equal(await page.locator('.swap-roster-match').count(),2);assert.equal(await page.locator('.swap-roster-match .swap-match-icon:visible').count(),2);
   const geometry=await page.locator('.swap-roster-scroll').evaluate(sc=>{const row=sc.querySelector('tbody tr>th'),head=sc.querySelector('thead tr>th'),cell=sc.querySelector('.swap-roster-cell');sc.scrollLeft=0;const start=row.getBoundingClientRect().left;sc.scrollLeft=Math.min(260,sc.scrollWidth-sc.clientWidth);const r=row.getBoundingClientRect(),hr=head.getBoundingClientRect(),sr=sc.getBoundingClientRect();const fixed=Math.abs(r.left-start)<2&&Math.abs(r.left-sr.left)<3&&Math.abs(hr.left-r.left)<2;const opaque=!getComputedStyle(row).backgroundColor.startsWith('rgba');const levels=Number(getComputedStyle(row).zIndex)>Number(getComputedStyle(cell).zIndex||0)||getComputedStyle(cell).zIndex==='auto';sc.scrollLeft=0;return {fixed,opaque,levels,cellHeight:cell.getBoundingClientRect().height};});assert.ok(geometry.fixed&&geometry.opaque&&geometry.levels&&geometry.cellHeight<=64,'Roster sticky column/cell geometry '+JSON.stringify(geometry));
   const alignment=await page.locator('.swap-roster-filter-grid').evaluate(e=>{const inputs=[...e.querySelectorAll('input')].map(x=>x.getBoundingClientRect());return {heights:inputs.map(x=>x.height),rows:[Math.abs(inputs[0].top-inputs[1].top),Math.abs(inputs[2].top-inputs[3].top)]};});assert.ok(alignment.heights.every(h=>Math.abs(h-44)<2)&&alignment.rows.every(d=>d<2),'Roster filter alignment '+JSON.stringify(alignment));
   await page.locator('#swap-roster-clear-filters').click();await page.locator('#swap-roster-filters summary').click();console.log('ROSTER_GEOMETRY_OK',width,theme,JSON.stringify({geometry,alignment}));
   await page.locator('.swap-roster-cell').filter({hasText:'06:00–12:30'}).click();await page.waitForFunction(()=>document.getElementById('swap-code').value==='LAA2'&&document.getElementById('swap-use-calendar').checked);assert.equal(await page.locator('#swap-from').inputValue(),'11/12/2026');await page.locator('#swap-submit').click();await page.locator('#swap-review-modal').waitFor({state:'visible'});await audit('direct');await page.route('**/api/shift-swaps/direct',async route=>{const response=await route.fetch();assert.equal(response.status(),200);await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Simulated connection loss'})});},{times:1});await page.locator('#swap-review-confirm').click();await page.locator('#swap-review-error').getByText(/Salvataggio non confermato/).waitFor();
   // A fresh device has no browser recovery history, but the account has the marker.
   const recoveryDevice=await browser.newContext();await mockShell(recoveryDevice);
   try{
    await recoveryDevice.addCookies(await context.cookies());
    const recoveryPage=await recoveryDevice.newPage();
    await recoveryPage.goto(base+'/cambi');
    await recoveryPage.locator('#swap-recovery-message').getByText(/1 operazioni risultano registrate/).waitFor();
    assert.equal(await recoveryPage.evaluate(()=>localStorage.getItem('intranet.swap.recovery.v1')),null);
   }finally{await recoveryDevice.close();}
   await page.reload();await page.locator('#swap-recovery-message').getByText(/1 operazioni risultano registrate/).waitFor();await audit('recovery');await page.locator('#swap-recovery-mine').click();await page.getByText('Proposta diretta · Proposta in attesa',{exact:true}).waitFor();await page.locator('#swap-recovery-dismiss').click();await page.locator('#swap-recovery').waitFor({state:'hidden'});assert.deepEqual((await (await context.request.get(base+'/api/shift-swaps/operations/recovery')).json()).items,[]);
   await p2.locator('#swap-tab-mine').click();await refreshFromFocus(p2);await p2.getByRole('button',{name:'Controlla proposta',exact:true}).click();await p2.locator('#swap-review-confirm').click();await p2.getByText('Proposta diretta · Accordo tra colleghi',{exact:true}).waitFor();
   await p2.locator('#swap-tab-roster').click();await p2.locator('#swap-roster-revoke').click();await p2.getByRole('alertdialog').getByRole('button',{name:'Disattiva',exact:true}).click();await p2.locator('#swap-roster-state').getByText('Non attiva',{exact:true}).waitFor();assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_roster_auto').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM shift_swap_roster WHERE user_id=?').get(other).n,0);await p2.locator('#swap-tab-mine').click();await refreshFromFocus(p2);await p2.getByText('Proposta diretta · Accordo tra colleghi',{exact:true}).waitFor();await peer.close();
   await page.locator('#swap-tab-board').click();
  } else {await page.locator('#swap-cancel-bottom').click();}
  await page.locator('#swap-filter-toggle').click();await page.locator('#swap-filter-month-trigger').click();await page.locator('#swap-filter-month-options [role=option]').filter({hasText:'gennaio 2027'}).click();assert.equal(await page.locator('#swap-filter-month').inputValue(),'01/2027');await page.locator('#swap-filter-kind-trigger').click();await page.locator('#swap-filter-kind-options [role=option]').filter({hasText:'Cambio riposo'}).click();await audit('filters');await page.locator('#swap-clear-filters').click();
  await page.locator('#swap-tab-mine').click();await page.locator('#swap-settings').click();await page.locator('#swap-settings-modal').waitFor({state:'visible'});await page.locator('#swap-matching').check();await page.locator('#swap-calendar-check').check();await audit('settings');await page.locator('#swap-save-prefs').click();await page.locator('#swap-settings-modal').waitFor({state:'hidden'});
  const centralPrefs=await openPrivacy();await centralPrefs.locator('[data-privacy-swap-preferences]').click();
  const prefDialog=page.getByRole('dialog',{name:'Preferenze cambi turno e riposo',exact:true});await prefDialog.waitFor();
  const checks=prefDialog.getByRole('checkbox');assert.equal(await checks.count(),2);assert.equal(await checks.nth(0).isChecked(),true);assert.equal(await checks.nth(1).isChecked(),true);await auditPrivacy(prefDialog,'privacy-preferences');
  await checks.nth(0).uncheck();assert.equal(await checks.nth(1).isDisabled(),true);assert.equal(await checks.nth(1).isChecked(),false);
  await prefDialog.getByRole('button',{name:'Salva preferenze',exact:true}).click();await prefDialog.waitFor({state:'hidden'});
  const state=(await (await context.request.get(base+'/api/privacy')).json()).swap_preferences;assert.equal(state.matching,false);assert.equal(state.calendar_check,false);
  await page.waitForFunction(()=>!document.getElementById('swap-matching').checked&&!document.getElementById('swap-calendar-check').checked);
  console.log('PRIVACY_PREFS_OK',width,theme);
  await page.locator('#swap-tab-board').click();await page.locator('#swap-new').click();assert.equal(await page.locator('#swap-kind option[value=vacation],#swap-mode option[value=open],#swap-mode option[value=dates],#swap-vacation-period').count(),0);
  assert.equal(await page.locator('#swap-tab-compatible').count(),0);
  await audit('work-only');
  if(width===390&&theme==='dark'){
   await page.locator('#swap-cancel-bottom').click();
   await page.locator('#swap-tab-mine').click();
   await context.setOffline(true);
   await page.locator('#swap-status').getByText(/Connessione assente/).waitFor();
   await context.setOffline(false);
   // Wait for the online authorization check to complete before opening the editor.
   await page.locator('#swap-new').waitFor({state:'visible'});
   // A second authenticated device revokes access while this editor is open.
   const device=await browser.newContext();await mockShell(device);
   try{
    assert.equal((await device.request.post(base+'/api/auth/login',{data:{matricola:'SWBROWSER',password:'Password!8'}})).status(),200);
    await page.locator('#swap-new').click();await page.locator('#swap-editor').waitFor({state:'visible'});
    await page.locator('#swap-code').fill('LAA1');
    const before=await device.request.get(base+'/api/shift-swaps/consent');assert.equal(before.status(),200);
    const policy=await before.json();
    assert.equal((await device.request.put(base+'/api/shift-swaps/consent',{data:{choice:'revoke',version:policy.policy.version,hash:policy.hash}})).status(),200);
    const denied=await device.request.get(base+'/api/shift-swaps');assert.equal(denied.status(),403);
    // Focus performs only the lightweight authorization check, even in an editor.
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('#swap-main').waitFor({state:'hidden'});
    await page.locator('#swap-consent').waitFor({state:'visible'});
    assert.equal(await page.locator('#swap-editor').isHidden(),true);
    assert.equal(await page.locator('#swap-code').inputValue(),'');
    assert.equal(await page.locator('#swap-recent-list').textContent(),'');
    assert.equal(await page.locator('#swap-review-data').innerText(),'');
    assert.equal(await page.locator('#swap-calendar-items').innerText(),'');
    for(const id of ['roster-state','roster-policy','recovery-message','calendar-status','calendar-period','rest-alternatives','rest-detail','source-info','review-note','review-error','form-error'])assert.equal(await page.locator('#swap-'+id).textContent(),'');
    for(const id of ['offer-start','offer-end','offer-paid','rest-extra-date','roster-date','roster-second'])assert.equal(await page.locator('#swap-'+id).inputValue(),'');
    assert.equal(await page.locator('#swap-matching').isChecked(),false);
    assert.equal(await page.locator('#swap-calendar-check').isChecked(),false);
    assert.equal((await device.request.put(base+'/api/shift-swaps/consent',{data:{choice:'accept',version:policy.policy.version,hash:policy.hash}})).status(),200);
    await refreshFromFocus(page);await page.locator('#swap-new').waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('swap-new').disabled&&document.getElementById('swap-status').textContent.includes('Autorizzazioni dell’area personale aggiornate'));
    // Independent Calendar and Roster consents belong to the same account.
    const rosterPolicy=await (await device.request.get(base+'/api/shift-swaps/roster/state')).json();
    assert.equal((await device.request.put(base+'/api/shift-swaps/roster/consent',{data:{choice:'accept',version:rosterPolicy.policy.version,hash:rosterPolicy.hash}})).status(),200);
    const acceptedRosterResponse=page.waitForResponse(async response=>response.url().endsWith('/api/shift-swaps/consent')&&response.request().method()==='GET'&&response.ok()&&(await response.json()).roster==='accept');
    await refreshFromFocus(page);await acceptedRosterResponse;
    await page.locator('#swap-new').waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('swap-new').disabled&&document.getElementById('swap-status').textContent.includes('Autorizzazioni dell’area personale aggiornate'));
    await page.locator('#swap-new').click();await page.locator('#swap-editor').waitFor({state:'visible'});
    assert.equal((await device.request.put(base+'/api/shift-swaps/roster/consent',{data:{choice:'revoke',version:rosterPolicy.policy.version,hash:rosterPolicy.hash}})).status(),200);
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('#swap-editor').waitFor({state:'hidden'});
    await page.locator('#swap-status').getByText(/Autorizzazioni dell’area personale aggiornate/).waitFor();
    assert.equal(await page.locator('#swap-editor').isHidden(),true);
    assert.equal(await page.locator('#swap-main').isVisible(),true);
    const privacy=await (await device.request.get(base+'/api/privacy')).json();
    const calendar=privacy.policies.calendar;
    await page.locator('#swap-new').click();await page.locator('#swap-editor').waitFor({state:'visible'});
    assert.equal((await device.request.post(base+'/api/privacy',{data:{purpose:'calendar',choice:'revoke',version:calendar.version,policy_hash:calendar.hash}})).status(),200);
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('#swap-editor').waitFor({state:'hidden'});
    await page.locator('#swap-status').getByText(/Autorizzazioni dell’area personale aggiornate/).waitFor();
    assert.equal(await page.locator('#swap-main').isVisible(),true);
    const account=await (await device.request.get(base+'/api/shift-swaps/consent')).json();
    assert.equal(account.state.choice,'accept');assert.equal(account.calendar,false);assert.equal(account.roster,'revoke');
   }finally{await device.close();}
  }
  assert.deepEqual(errors,[],'uncaught browser errors');
  await context.close();
  // Remove only test-generated requests between viewport runs.
  db.prepare('DELETE FROM shift_swap_requests').run();db.prepare('DELETE FROM shift_swap_preferences').run();
 }
 console.log('SWAP_BROWSER_OK: 8 viewport/theme combinations, calendar, catalog, dates/times, filters, matching, publication, two-user proposal/acceptance, copy, company outcome, calendar update, work-only; screenshots saved.');
}finally{await browser.close();await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
