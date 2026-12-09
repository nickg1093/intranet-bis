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
   assert.equal(await p.locator('#btn-cambi,#btn-discussions').count(),0);assert.equal(await p.locator('#nav-more-actions button[aria-label="Privacy e consensi"]').count(),1);await p.keyboard.press('Escape');
   if(allowed){
    await p.evaluate(()=>{window.__navIdentity=document.querySelector('.top-nav');});
    await p.locator('#home-cambi').click();await p.waitForURL(base+'/?view=cambi');assert.equal(await p.evaluate(()=>window.__navIdentity===document.querySelector('.top-nav')),true);assert.equal(await p.locator('.top-nav').count(),1);
    await p.locator('#swap-consent').waitFor({state:'visible'});
    assert.equal((await (await nav.request.get(base+'/api/shift-swaps/consent')).json()).state.choice,'unset');
    assert.equal((await nav.request.get(base+'/api/shift-swaps')).status(),403);
    await p.locator('#btn-back').click();await p.locator('#dashboard').waitFor({state:'visible'});assert.equal(await p.locator('#swap-view').isHidden(),true);
    await p.locator('#home-cambi').click();await p.waitForURL(base+'/?view=cambi');assert.equal(await p.evaluate(()=>window.__navIdentity===document.querySelector('.top-nav')),true);
    await p.locator('#swap-consent').waitFor({state:'visible'});
    await p.goBack();await p.locator('#dashboard').waitFor({state:'visible'});assert.equal(await p.locator('#swap-view').isHidden(),true);
    const callsAfterExit=swapCalls;await p.evaluate(()=>{window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));});await p.waitForTimeout(150);assert.equal(swapCalls,callsAfterExit,'Hidden Cambio must not request account or board data');assert.equal(await p.locator('#swap-consent').isHidden(),true);assert.equal(await p.locator('#swap-main').isHidden(),true);
   }else{
    await p.locator('#home-customize').click();
    assert.equal(await p.locator('.home-order-list [data-panel-id="cambi"]').count(),0);
    assert.equal((await nav.request.put(base+'/api/shift-swaps/consent',{data:{choice:'accept',version:swapPolicy.version,hash:swapPolicyHash}})).status(),403);
   }
  }finally{await nav.close();}
 }
 console.log('SWAP_HOME_NAV_OK: sailor/inspector visibility, canonical home entry and no automatic consent');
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
  async function auditViewport(label){
   const geometry=await page.evaluate(expected=>({expected,inner:innerWidth,client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,visual:visualViewport?.width,scale:visualViewport?.scale,overflow:[...document.querySelectorAll('body *')].filter(e=>!e.closest('.swap-roster-scroll')&&e.getClientRects().length&&e.getBoundingClientRect().right>expected+1).slice(0,12).map(e=>({id:e.id,tag:e.tagName,cls:typeof e.className==='string'?e.className:'',right:Math.round(e.getBoundingClientRect().right)}))}),width);
   console.log('VIEWPORT_GEOMETRY '+label+' '+JSON.stringify(geometry));
   if(geometry.scroll>width+1){
    const diagnostics=await page.evaluate(()=>{
     const host=document.querySelector('.swap-roster-scroll'),root=document.documentElement;
     if(!host)return null;
     const describe=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {tag:e.tagName,id:e.id,cls:typeof e.className==='string'?e.className:'',left:r.left,right:r.right,width:r.width,client:e.clientWidth,scroll:e.scrollWidth,position:s.position,overflowX:s.overflowX,contain:s.contain,offsetParent:e.offsetParent?.className||e.offsetParent?.tagName||null};};
     const hidden=[...host.querySelectorAll('.swap-visually-hidden')],previous=hidden.map(e=>e.getAttribute('style'));
     const result={host:describe(host),table:describe(host.querySelector('table')),ancestors:[],hidden:hidden.slice(-4).map(describe),widthBefore:root.scrollWidth};
     for(let e=host.parentElement;e;e=e.parentElement)result.ancestors.push(describe(e));
     try{hidden.forEach(e=>e.style.setProperty('display','none','important'));result.widthWithoutHiddenText=root.scrollWidth;}
     finally{hidden.forEach((e,i)=>previous[i]===null?e.removeAttribute('style'):e.setAttribute('style',previous[i]));}
     return result;
    });
    console.log('ROSTER_OVERFLOW_DIAGNOSTICS '+JSON.stringify(diagnostics));
   }
   assert.ok(Math.abs(geometry.inner-width)<=1&&geometry.client<=width+1&&geometry.scroll<=width+1&&Math.abs((geometry.visual??width)-width)<=1&&Math.abs((geometry.scale??1)-1)<.01,label+' expanded mobile viewport '+JSON.stringify(geometry));
  }
  const audit=async label=>{
   await auditViewport(label);
   const nav=page.locator('.swap-navigation');
   if(await nav.isVisible()){
    const n=await nav.evaluate(e=>{const b=[...e.querySelectorAll('[role=tab]')].map(x=>{const r=x.getBoundingClientRect();return {top:r.top,bottom:r.bottom,width:r.width,height:r.height};});return b;});
    assert.ok(n.length===3&&n.every(b=>b.height>=44&&b.width>=44&&Math.abs(b.width-n[0].width)<1.5&&Math.abs(b.top-n[0].top)<1.5&&Math.abs(b.bottom-n[0].bottom)<1.5),label+' navigation alignment '+JSON.stringify(n));
   }
   if(await page.locator('#swap-roster-period-open').isVisible()){
    const g=await page.locator('#swap-roster-period-open').evaluate(e=>{const p=e.getBoundingClientRect(),t=e.querySelector('span').getBoundingClientRect(),i=e.querySelector('svg').getBoundingClientRect(),siblings=[...e.parentElement.children].map(n=>n.getBoundingClientRect().height);return {center:Math.abs(t.top+t.height/2-i.top-i.height/2),right:i.left-t.right,inside:i.right<=p.right+1&&t.left>=p.left-1,height:p.height,siblings,scroll:e.scrollWidth,client:e.clientWidth};});
    assert.ok(g.center<=1.5&&g.right>=0&&g.inside&&g.height>=44&&g.siblings.every(h=>Math.abs(h-g.height)<1.5)&&g.scroll<=g.client+1,label+' period icon and text alignment '+JSON.stringify(g));
   }
   if(await page.locator('#swap-roster-modes').isVisible()){const sizes=await page.locator('#swap-roster-modes').evaluate(e=>({group:e.getBoundingClientRect().height,buttons:[...e.querySelectorAll('button')].map(b=>({h:b.getBoundingClientRect().height,w:b.getBoundingClientRect().width,top:b.getBoundingClientRect().top}))}));assert.ok(sizes.group<=60&&sizes.buttons.every(b=>b.h>=44&&b.h<=52&&Math.abs(b.w-sizes.buttons[0].w)<2&&Math.abs(b.top-sizes.buttons[0].top)<1),label+' roster selector geometry '+JSON.stringify(sizes));}
   const layout=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,unnamed:[...document.querySelectorAll('#swap-view button,#swap-view input:not([type=hidden]),#swap-view select,[id^=swap-][role=dialog] button,.modal-overlay[id^=swap-] button')].filter(n=>n.getClientRects().length&&!n.disabled&&!n.getAttribute('aria-label')&&!n.getAttribute('aria-labelledby')&&!n.textContent.trim()&&!n.labels?.length).map(n=>n.id),icons:document.querySelectorAll('svg use').length}));
   assert.ok(layout.scroll<=layout.w+1,label+' horizontal overflow '+JSON.stringify(layout));assert.deepEqual(layout.unnamed,[],label+' unnamed controls');assert.ok(layout.icons>10);
   const iconAudit=await page.evaluate(async()=>{const response=await fetch('/icons/sprite.svg');const xml=new DOMParser().parseFromString(await response.text(),'image/svg+xml');const known=new Set([...xml.querySelectorAll('symbol[id]')].map(e=>e.id));const uses=[...document.querySelectorAll('#swap-view svg use,[id^=swap-][role=dialog] svg use,.modal-overlay[id^=swap-] svg use')];return {invalid:uses.filter(e=>!known.has(e.getAttribute('href')?.split('#')[1])).map(e=>e.getAttribute('href')),empty:uses.filter(e=>e.closest('svg').getClientRects().length&&getComputedStyle(e.closest('svg')).visibility!=='hidden').flatMap(e=>{try{const b=e.getBBox();return b.width>0&&b.height>0?[]:[e.getAttribute('href')];}catch{return [e.getAttribute('href')];}})};});
   assert.deepEqual(iconAudit.invalid,[],label+' missing SVG symbols');assert.deepEqual(iconAudit.empty,[],label+' empty rendered SVGs');
   const geometry=await page.evaluate(()=>{const v=document.querySelector('#swap-view'),heading=v.querySelector('.swap-heading'),toolbar=document.querySelector('#view-toolbar'),main=document.querySelector('#swap-main'),nav=v.querySelector('.swap-navigation');return {display:getComputedStyle(v).display,top:v.getBoundingClientRect().top,headingTop:heading.getBoundingClientRect().top,toolbarBottom:toolbar.getBoundingClientRect().bottom,left:v.getBoundingClientRect().left,toolbarLeft:toolbar.getBoundingClientRect().left,navTop:nav.getBoundingClientRect().top,mainTop:main.getBoundingClientRect().top,navVisible:nav.getClientRects().length>0,hasShared:v.classList.contains('card')&&v.classList.contains('surface')};});
   assert.equal(geometry.display,'block');assert.ok(geometry.hasShared);assert.ok(Math.abs(geometry.left-geometry.toolbarLeft)<=2,label+' inconsistent view margin');assert.ok(geometry.headingTop-geometry.top<=4,label+' displaced heading');if(label==='board'&&geometry.navVisible)assert.ok(geometry.navTop-geometry.mainTop<180,label+' vertically displaced navigation');
   const brokenTabs=await page.evaluate(()=>[...document.querySelectorAll('.swap-tabs [role=tab]:not(#swap-tab-mine) span')].filter(e=>e.getClientRects().length).flatMap(e=>{const r=document.createRange();r.selectNodeContents(e);const rects=[...r.getClientRects()],b=e.closest('button').getBoundingClientRect();return rects.length!==1||rects.some(x=>x.left<b.left-1||x.right>b.right+1)?[e.textContent]:[];}));assert.deepEqual(brokenTabs,[],label+' fragmented tab labels');
   assert.ok(await page.locator('#ui-notices .ui-notice').count()<=1,label+' stacked notices');
   const issues=await page.evaluate(()=>{const parse=s=>{const m=s.match(/^rgba?\(([^)]+)\)$/);return m?m[1].split(',').map(Number):null;};const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);const background=e=>{for(let p=e;p;p=p.parentElement){const c=parse(getComputedStyle(p).backgroundColor);if(c&&(c[3]===undefined||c[3]>=.999))return c;}return null;};return [...document.querySelectorAll('#view-title,.swap-item h3,.shared-choice-trigger,.shared-choice-option:not(:disabled),.swap-roster-cell,#swap-review-title,#swap-history-status,.swap-tabs button')].filter(e=>e.getClientRects().length&&!e.disabled&&e.textContent.trim()).flatMap(e=>{const fg=parse(getComputedStyle(e).color),bg=background(e);if(!fg||!bg||(fg[3]!==undefined&&fg[3]<.999))return [];const a=lum(fg),b=lum(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);return ratio<4.5?[{text:e.textContent.trim().slice(0,45),ratio:Math.round(ratio*100)/100,fg,bg}]:[];});});
   assert.deepEqual(issues,[],label+' low contrast on sampled controls');
   await page.screenshot({path:path.join(output,width+'-'+theme+'-'+label+'.png'),fullPage:!(await page.locator('.modal-overlay:not([hidden])').count())});
  };
  await page.goto(base+'/cambi');await page.locator('#swap-main').waitFor({state:'visible'});await page.locator('#swap-new').waitFor({state:'visible'});assert.equal(await page.locator('.swap-section-actions').count(),0);assert.equal(await page.locator('#swap-refresh').isHidden(),true);assert.equal(await page.locator('#swap-settings,#swap-settings-modal').count(),0);assert.equal(await page.locator('#swap-export').isHidden(),true);await audit('board');assert.equal(await page.locator('#swap-view details').count(),0);await page.locator('#swap-filter-toggle').click();const filterSheet=page.locator('.swap-sheet-overlay');await filterSheet.waitFor();assert.equal(await filterSheet.getByRole('dialog',{name:'Filtri',exact:true}).count(),1);await page.keyboard.press('Escape');await filterSheet.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.id==='swap-filter-toggle');assert.equal(await page.locator('#swap-view').evaluate(e=>e.inert),false);
  const privacyPanel=await openPrivacy();
  for(const key of ['calendar','shift_swaps','shift_swap_roster','shift_swap_contact'])assert.equal(await privacyPanel.locator('[data-privacy-purpose="'+key+'"]').count(),1);
  assert.match(await privacyPanel.locator('[data-privacy-purpose="shift_swaps"]').innerText(),/Attivo/);
  assert.equal(await privacyPanel.locator('[data-privacy-swap-preferences]').count(),1);
  await auditPrivacy(privacyPanel,'privacy-central');await privacyPanel.locator('[data-privacy-purpose="shift_swaps"]').click();
  const consentPanel=page.locator('.privacy-screen [role=dialog]');await consentPanel.waitFor();assert.match(await consentPanel.innerText(),/Cambio turno/);await consentPanel.getByRole('button',{name:'Leggi l’informativa completa',exact:true}).click();const notice=page.getByRole('dialog',{name:'Informativa completa',exact:true});await notice.waitFor();await page.keyboard.press('Escape');await notice.waitFor({state:'hidden'});assert.equal(await consentPanel.getByRole('button',{name:'Revoca e cancella i dati della funzione',exact:true}).count(),1);await consentPanel.getByRole('button',{name:'Chiudi',exact:true}).click();
  const prefPanel=await openPrivacy();await prefPanel.locator('[data-privacy-swap-preferences]').click();const preferences=page.getByRole('dialog',{name:'Preferenze cambio turno',exact:true});await preferences.waitFor();assert.equal(await preferences.getByRole('checkbox').count(),2);await preferences.getByRole('button',{name:'Chiudi',exact:true}).click();
  await page.locator('#swap-tab-mine').click();await page.locator('#swap-export').waitFor();assert.equal(await page.locator('#swap-export').getAttribute('href'),'/api/shift-swaps/export');await page.locator('#swap-tab-board').click();assert.equal(await page.locator('#swap-export').isHidden(),true);
  console.log('NAV_SINGLE_ENTRY_OK',width,theme);
  console.log('PRIVACY_LAYOUT_OK',width,theme);

  assert.equal(await page.locator('#swap-goals button').count(),1);
  assert.equal(await page.locator('#swap-new-rest').count(),0);
  assert.equal(await page.locator('#swap-new').innerText(),'Nuovo cambio');
  assert.doesNotMatch(await page.locator('#home-cambi').textContent(),/\bBETA\b/i);
  assert.doesNotMatch(await page.locator('#swap-view .swap-intro').textContent(),/\bBETA\b/i);
  assert.match(await page.locator('#schedule-open-ordinances').textContent(),/\bBETA\b/);
  const policyLabel=await (await context.request.get(base+'/api/shift-swaps/consent')).json();
  assert.doesNotMatch(policyLabel.policy.display_text,/\bBETA\b/i);
  assert.match(policyLabel.policy.text,/\bBETA\b/i,'Historical consent text is preserved');
  const legalPage=await (await context.request.get(base+'/legal.html')).text();
  assert.match(legalPage,/<h3 id="shift_swaps">Cambio turno<\/h3>/);
  await page.locator('#swap-new').click();
  const entry=page.locator('#swap-bundle-panel');await entry.waitFor();
  assert.equal(await entry.locator('.swap-entry-choice').count(),3);
  assert.ok(await entry.getByRole('button',{name:/Offri un turno/}).isVisible());
  assert.ok(await entry.getByRole('button',{name:/Cerca nel prospetto/}).isVisible());
  assert.ok(await entry.getByRole('button',{name:/Proponi a un collega/}).isVisible());
  const entryGeometry=await entry.locator('.swap-entry-choice').evaluateAll(nodes=>nodes.map(e=>{const r=e.getBoundingClientRect();return {w:r.width,h:r.height,left:r.left,scroll:e.scrollWidth,client:e.clientWidth};}));
  assert.ok(entryGeometry.every(x=>x.h>=44&&Math.abs(x.w-entryGeometry[0].w)<2&&Math.abs(x.left-entryGeometry[0].left)<2&&x.scroll<=x.client+1),'Entry geometry '+JSON.stringify(entryGeometry));
  await audit('entry-chooser');
  await entry.getByRole('button',{name:/Offri un turno/}).click();await page.locator('#swap-form').waitFor();
  assert.equal(await page.locator('#swap-mode-wrap').isHidden(),true);
  assert.equal(await page.locator('#swap-wanted-from-wrap').isVisible(),true);
  await page.locator('#swap-load-calendar').click();await page.locator('#swap-calendar-items button').filter({hasText:'08/12/2026'}).click();
  assert.equal(await page.locator('#swap-from').inputValue(),'08/12/2026');assert.equal(await page.locator('#swap-wanted-from').inputValue(),'08/12/2026');assert.equal(await page.locator('#swap-mode').inputValue(),'same');
  await page.locator('#swap-wanted-from').fill('19/12/2026');await page.locator('#swap-wanted-from').dispatchEvent('change');assert.equal(await page.locator('#swap-mode').inputValue(),'rest',JSON.stringify(await page.locator('#swap-wanted-from').evaluate(n=>({wanted:n.value,own:document.getElementById('swap-from').value,type:n.type}))));await audit('offer-auto-type');await page.locator('#swap-wanted-advanced-open').click();await page.locator('.swap-sheet-overlay').waitFor();assert.equal(await page.locator('#swap-view').evaluate(e=>e.inert),true);await page.locator('#swap-start').fill('06:00');await page.locator('#swap-start').dispatchEvent('change');await page.locator('.swap-sheet-overlay .swap-icon-action').click();await page.locator('.swap-sheet-overlay').waitFor({state:'hidden'});assert.equal(await page.locator('#swap-wanted-advanced').isHidden(),true);assert.equal(await page.locator('#swap-wanted-count').textContent(),'1');assert.equal(await page.locator('#swap-start').inputValue(),'06:00');await page.locator('#swap-more-editor').click();await page.locator('.swap-sheet-overlay').getByRole('button',{name:'Salva bozza privata',exact:true}).waitFor();await page.keyboard.press('Escape');
  await page.locator('#swap-cancel-bottom').click();
  if(width===390&&theme==='dark'){
   const api=base+'/api/shift-swaps',consent=await (await context.request.get(api+'/consent')).json(),headers={'X-Shift-Swap-Account':consent.account_scope,'X-Shift-Swap-Access':consent.access_revision};
   const offer={id:randomUUID(),offer:{kind:'work',from:'2026-12-11',code:'LAA2'},wanted:{mode:'rest',from:'2026-12-19',to:'2026-12-20',rest_dates:['2026-12-19','2026-12-20'],comp_rest_dates:['2026-12-19']},calendar:true,rest_confirmed:true};
   const previewResponse=await context.request.post(api+'/requests/preview',{headers,data:offer});assert.equal(previewResponse.status(),200,await previewResponse.text());
   const preview=await previewResponse.json();const publish=await context.request.post(api+'/requests',{headers,data:{...offer,review_token:preview.review_token}});assert.equal(publish.status(),200,await publish.text());
   await page.goto(base+'/cambi?richiesta='+offer.id);await page.locator('#swap-main').waitFor();
   const copy=page.getByRole('button',{name:'Copia per WhatsApp',exact:true});await copy.waitFor();
   await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__whatsapp=text;}}});});
   await copy.click();const expected=['Cerco un cambio turno.','Offro: 11/12/2026 · LAA2 · 10:15–18:10','Cerco un turno il 19/12/2026 (RC) oppure il 20/12/2026 (R).','','Per proporre un cambio, apri l’offerta:',base+'/cambi?richiesta='+offer.id].join('\n');
   assert.equal(await page.evaluate(()=>window.__whatsapp),expected);
   await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied');}}});});
   await copy.click();await copy.click();const fallback=page.getByRole('textbox',{name:'Testo da copiare per WhatsApp',exact:true});assert.equal(await fallback.count(),1);assert.equal(await fallback.inputValue(),expected);
   await page.screenshot({path:path.join(output,width+'-'+theme+'-whatsapp.png')});
   const guest=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await mockShell(guest);
   try{
    const gp=await guest.newPage();await gp.goto(base+'/cambi?richiesta='+offer.id);assert.match(gp.url(),/login\.html/);assert.equal(new URL(gp.url()).searchParams.get('returnTo'),'/cambi?richiesta='+offer.id);
    assert.equal((await guest.request.post(base+'/api/auth/login',{data:{matricola:'SWOTHER',password:'Password!8'}})).status(),200);
    await gp.goto(base+new URL(gp.url()).searchParams.get('returnTo'));await gp.getByRole('button',{name:'Proponi cambio',exact:true}).waitFor();
    assert.equal((await context.request.post(api+'/requests/'+offer.id+'/cancel',{headers,data:{}})).status(),200);
    await gp.reload();await gp.getByText('La richiesta condivisa non è più disponibile, è scaduta oppure non appartiene alla tua qualifica.',{exact:true}).waitFor();
   }finally{await guest.close();}
   console.log('WHATSAPP_BROWSER_OK '+expected.replace(base,'https://example.invalid'));
   await page.goto(base+'/cambi');await page.locator('#swap-main').waitFor();
  }
  await page.locator('#swap-tab-roster').click();await page.locator('[data-roster-mode=week]').click();
  await page.locator('#swap-roster-period-open').click();if(width<=390){await page.locator('#swap-roster-period-fields .shift-picker-trigger').click();const day=page.locator('.swap-sheet-overlay .swap-picker-list .shift-picker-day').first();await day.waitFor();const bounds=await day.boundingBox();assert.ok(bounds.width>=44&&bounds.height>=44);await page.keyboard.press('Escape');}await page.locator('#swap-roster-date').fill('08/12/2026');await page.locator('#swap-roster-date').dispatchEvent('change');await page.locator('.swap-sheet-footer').getByRole('button',{name:'Chiudi',exact:true}).click();
  await page.locator('.swap-roster-table').waitFor();
  await page.locator('.swap-roster-peer').filter({hasText:'Collega Test'}).waitFor();
  assert.doesNotMatch(await page.locator('.swap-roster-table').innerText(),/Nota|Malattia/);
  const rosterContainment=await page.locator('.swap-roster-scroll').evaluate(host=>({width:host.clientWidth,scroll:host.scrollWidth,position:getComputedStyle(host).position,contain:getComputedStyle(host).contain,missing:[...host.querySelectorAll('td .swap-visually-hidden')].map(e=>({label:e.textContent,local:e.offsetParent===e.closest('td')}))}));
  if(width<=430)assert.ok(rosterContainment.scroll>rosterContainment.width,'Week must remain locally horizontally scrollable at '+width+'px');
  assert.ok(rosterContainment.missing.length&&rosterContainment.missing.every(e=>e.local&&e.label==='Dato non condiviso'),'Accessible missing-day text must be anchored to its cell');
  await audit('roster-week');assert.match(await page.locator('#swap-roster-state').innerText(),/^Attivo$/);assert.match(await page.locator('#swap-roster-summary').innerText(),/giornat[ae] condivis[ae]/);assert.equal(await page.locator('#swap-roster-revoke').isHidden(),true);await page.locator('#swap-roster-policy-open').click();await page.getByRole('dialog',{name:'Calendario condiviso',exact:true}).waitFor();assert.equal(await page.locator('#swap-roster-revoke').isVisible(),true);await page.keyboard.press('Escape');await page.locator('.swap-sheet-overlay').waitFor({state:'hidden'});await page.locator('#swap-roster-help-open').click();await page.locator('.swap-sheet-overlay').getByRole('dialog',{name:'Come leggere il prospetto'}).waitFor();await page.keyboard.press('Escape');await page.locator('#swap-roster-filters-open').click();await page.locator('.swap-sheet-overlay').waitFor();await page.locator('#swap-roster-code').fill('LAA1');
  const filterReset=page.locator('#swap-roster-clear-filters');
  await filterReset.scrollIntoViewIfNeeded();
  await auditViewport('roster-filter-sheet');
  const filterGeometry=await filterReset.evaluate(button=>{
   const rect=button.getBoundingClientRect(),dialog=button.closest('.swap-sheet-dialog'),scroll=dialog.querySelector('.swap-sheet-content'),footer=dialog.querySelector('.swap-sheet-footer'),bodyRect=scroll.getBoundingClientRect(),footerRect=footer.getBoundingClientRect();
   const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
   return {hit:hit===button||button.contains(hit),inside:rect.top>=footerRect.top-1&&rect.bottom<=footerRect.bottom+1,visible:rect.top>=0&&rect.bottom<=innerHeight+1,independent:footer.contains(button)&&!scroll.contains(button),noOverlap:bodyRect.bottom<=footerRect.top+1,rect:{x:rect.x,y:rect.y,w:rect.width,h:rect.height},viewport:{width:innerWidth,height:innerHeight,scale:visualViewport?.scale}};
  });
  await page.screenshot({path:path.join(output,width+'-'+theme+'-E13-roster-filters.png')});
  assert.ok(filterGeometry.hit&&filterGeometry.inside&&filterGeometry.visible&&filterGeometry.independent&&filterGeometry.noOverlap,'Roster filter click geometry '+JSON.stringify(filterGeometry));
  console.log('E13_FILTER_GEOMETRY '+width+' '+theme+' '+JSON.stringify(filterGeometry));
  await filterReset.click();
  assert.equal(await page.locator('#swap-roster-code').inputValue(),'');
  await page.locator('.swap-sheet-footer').getByRole('button',{name:'Chiudi',exact:true}).click();
  assert.equal(await page.locator('#swap-roster-filters #swap-roster-clear-filters').count(),1,'Reset restored to original filter container');
  await page.locator('[data-roster-mode=month]').click();await page.locator('.swap-roster-table thead th').nth(7).waitFor();await audit('roster-month');assert.equal(await page.locator('#swap-roster-period-label').innerText(),'Dicembre 2026');assert.equal(await page.locator('#swap-roster-results .swap-pagination').count(),0);console.log('SWAP_ALIGNMENT_OK',width,theme);
  if(width===390&&theme==='dark'){
   const pattern='**/api/shift-swaps/roster/period?*';const fake=async route=>{const response=await route.fetch(),payload=await response.json();await route.fulfill({response,json:{...payload,hasNext:true}});};
   await page.route(pattern,fake);await page.locator('[data-roster-mode=week]').click();await page.locator('#swap-roster-results .swap-pagination').waitFor();
   const pg=await page.locator('#swap-roster-results .swap-pagination').evaluate(e=>[...e.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect(),s=b.querySelector('span').getBoundingClientRect(),i=b.querySelector('svg').getBoundingClientRect();return {height:r.height,center:Math.abs(s.top+s.height/2-i.top-i.height/2),textHeight:s.height,line:parseFloat(getComputedStyle(b).lineHeight),iconBefore:i.right<=s.left+1,iconAfter:i.left>=s.right-1,scroll:b.scrollWidth,client:b.clientWidth};}));
   assert.ok(pg.every(b=>b.height>=44&&b.center<=1.5&&b.textHeight<=b.line+1&&b.scroll<=b.client+1)&&pg[0].iconBefore&&pg[1].iconAfter,'Pager alignment '+JSON.stringify(pg));await page.unroute(pattern,fake);
   await page.locator('[data-roster-mode=month]').click();await page.locator('.swap-roster-table thead th').nth(7).waitFor();assert.equal(await page.locator('#swap-roster-results .swap-pagination').count(),0);
  }
  await auditViewport('roster-before-scroll');
  const geo=await page.locator('.swap-roster-scroll').evaluate(e=>{const t=e.querySelector('tbody th'),before=t.getBoundingClientRect().left;e.scrollLeft=e.scrollWidth;const after=t.getBoundingClientRect().left;const style=getComputedStyle(t);return {before,after,background:style.backgroundColor,z:Number(style.zIndex),scroll:e.scrollLeft};});
  await auditViewport('roster-after-scroll');
  assert.ok(Math.abs(geo.before-geo.after)<2&&geo.z>=4,'Sticky colleague geometry '+JSON.stringify(geo));
  await page.locator('.swap-roster-peer').filter({hasText:'Collega Test'}).click();
  await page.locator('[data-pair-index="0"]').waitFor();assert.equal(await entry.locator('[data-pair-index]').count(),1);
  const choose=async(target,index,side,date)=>{
   const field=target.locator('[data-pair-index="'+index+'"] .swap-bundle-field').nth(side);
   await field.locator('.swap-bundle-choice').click();await target.locator('.swap-sheet-overlay .swap-bundle-choices button').filter({hasText:date}).click();
  };
  assert.equal(await entry.locator('[data-pair-index="0"] .swap-bundle-field').count(),1);
  await choose(page,0,0,'08/12/2026');
  await entry.getByRole('button',{name:'Aggiungi un altro turno',exact:true}).click();
  await choose(page,1,0,'11/12/2026');
  assert.equal(await entry.locator('[data-pair-index]').count(),2);
  const remove=entry.getByRole('button',{name:'Rimuovi scambio 2',exact:true}),removeBox=await remove.boundingBox();assert.ok(removeBox.width>=44&&removeBox.height>=44);
  await audit('bundle-editor');await page.locator('[data-pair-index="0"] .swap-bundle-choice').first().click();await page.locator('.swap-sheet-overlay').waitFor();const sheetGeo=await page.locator('.swap-sheet-dialog').evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,w:innerWidth,scroll:e.scrollWidth,client:e.clientWidth};});assert.ok(sheetGeo.left>=0&&sheetGeo.right<=sheetGeo.w+1&&sheetGeo.scroll<=sheetGeo.client+1);await page.keyboard.press('Escape');await page.locator('.swap-sheet-overlay').waitFor({state:'hidden'});
  await remove.click();assert.equal(await entry.locator('[data-pair-index]').count(),1);
  await entry.getByRole('button',{name:'Aggiungi un altro turno',exact:true}).click();
  await choose(page,1,0,'11/12/2026');
  await entry.getByRole('button',{name:'Verifica proposta',exact:true}).click();
  await page.locator('#swap-review-modal').waitFor();assert.equal(await page.locator('#swap-review-modal details').count(),0);
  assert.equal(await page.locator('#swap-review-comparison .swap-bundle-card').count(),2);
  assert.match(await page.locator('#swap-review-comparison').innerText(),/Ore retribuite/);
  assert.doesNotMatch(await page.locator('#swap-review-comparison').innerText(),/Nota privata|Nota collega/);
  await audit('bundle-review');
  const reviewPairs=page.locator('#swap-review-comparison .swap-bundle-card .swap-pair-side');
  assert.equal(await reviewPairs.count(),4);
  for(const side of await reviewPairs.all()){
   const geometry=await side.evaluate(el=>({display:getComputedStyle(el).display,direction:getComputedStyle(el).flexDirection,top:[...el.children].map(c=>c.getBoundingClientRect().top),overflow:el.scrollWidth>el.clientWidth+1}));
   assert.equal(geometry.display,'flex');assert.equal(geometry.direction,'column');assert.ok(geometry.top.every((v,i,a)=>i===0||v>a[i-1]));assert.equal(geometry.overflow,false);
  }
  assert.equal(await page.locator('#swap-review-modal .shift-form-actions').evaluate(el=>getComputedStyle(el).position),'static');
  await page.screenshot({path:path.join(output,width+'-'+theme+'-E01-review.png')});
  await page.locator('#swap-review-comparison').getByRole('button',{name:'Confronto ore e indennità',exact:true}).click();
  const impactDialog=page.getByRole('dialog',{name:'Confronto ore e indennità',exact:true});
  await impactDialog.waitFor();
  assert.equal(await impactDialog.getByRole('button',{name:'Giornate scambiate',exact:true}).getAttribute('aria-pressed'),'true');
  await impactDialog.getByRole('button',{name:'Mostra tutte le voci',exact:true}).click();
  await impactDialog.locator('[data-metric="paid_total"]').waitFor();
  assert.ok(await impactDialog.locator('.swap-delta-zero').count()>0);
  await impactDialog.getByRole('button',{name:'Dicembre 2026',exact:true}).click();
  assert.match(await impactDialog.locator('.swap-impact-summary').innerText(),/mese intero/);
  const impactGeo=await impactDialog.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,w:innerWidth,overflow:[...e.querySelectorAll('.swap-impact-table,.swap-sheet-content')].some(x=>x.scrollWidth>x.clientWidth+1)};});
  assert.ok(impactGeo.left>=-1&&impactGeo.right<=impactGeo.w+1&&!impactGeo.overflow,'Impact dialog overflow '+JSON.stringify(impactGeo));
  await page.screenshot({path:path.join(output,width+'-'+theme+'-bundle-impact.png')});
  await impactDialog.getByRole('button',{name:'Mostra solo le differenze',exact:true}).click();
  assert.equal(await impactDialog.locator('tbody .swap-delta-zero').count(),0);
  await page.keyboard.press('Escape');await impactDialog.waitFor({state:'hidden'});
  if(width===390&&theme==='dark'){
   const before=db.prepare('SELECT user_id,shift_date,code,paid_minutes FROM personal_shifts WHERE user_id IN (?,?) ORDER BY user_id,shift_date').all(u,other);
   await page.locator('#swap-review-confirm').click();await page.locator('#swap-editor').waitFor({state:'hidden'});
   await page.locator('[data-practice=active]').click();const card=page.locator('#swap-recent-list .swap-bundle-card[data-proposal-id]').first();await card.waitFor();const tid=await card.getAttribute('data-proposal-id');
   const peer=await browser.newContext({viewport:{width:390,height:844},colorScheme:'dark'});await mockShell(peer);
   try{
    await peer.addInitScript(date=>{const Native=Date;globalThis.Date=class extends Native{constructor(...a){super(...(a.length?a:[date]));}static now(){return date;}};},date);
    assert.equal((await peer.request.post(base+'/api/auth/login',{data:{matricola:'SWOTHER',password:'Password!8'}})).status(),200);
    const p2=await peer.newPage();p2.setDefaultTimeout(12000);p2.on('pageerror',e=>errors.push(e.message));
    await p2.goto(base+'/cambi');await p2.locator('#swap-main').waitFor();await p2.locator('#swap-tab-mine').click();
    const card2=p2.locator('[data-proposal-id="'+tid+'"]');await card2.waitFor();
    await card2.getByRole('button',{name:'Altre azioni',exact:true}).click();await p2.locator('.swap-sheet-overlay').getByRole('button',{name:'Controproponi',exact:true}).click();await p2.locator('[data-pair-index="1"]').waitFor();
    await p2.getByRole('button',{name:'Verifica proposta',exact:true}).click();await p2.locator('#swap-review-modal').waitFor();await p2.locator('#swap-review-confirm').click();await p2.locator('#swap-editor').waitFor({state:'hidden'});
    await refreshFromFocus(page);await page.locator('[data-practice=todo]').click();
    await card.getByRole('button',{name:'Controlla e accetta',exact:true}).click();await page.locator('#swap-review-confirm').click();await page.locator('#swap-review-modal').waitFor({state:'hidden'});
    assert.deepEqual(db.prepare('SELECT user_id,shift_date,code,paid_minutes FROM personal_shifts WHERE user_id IN (?,?) ORDER BY user_id,shift_date').all(u,other),before);
    await card.getByRole('button',{name:'Prepara email',exact:true}).click();await page.locator('#swap-review-modal').waitFor();
    assert.match(await page.locator('#swap-review-comparison textarea').inputValue(),/08\/12\/2026/);assert.match(await page.locator('#swap-review-comparison textarea').inputValue(),/11\/12\/2026/);
    const mailArea=page.locator('#swap-review-comparison textarea'),body=await mailArea.inputValue();
    const mailto=new URL(await page.locator('#swap-review-mail-link').getAttribute('href'));assert.equal(mailto.searchParams.get('body').replace(/\r\n/g,'\n'),body);
    assert.equal(mailto.searchParams.get('subject'),'Richiesta cambi turno | 2 cambi');
    await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copied=text;}}});});
    await page.getByRole('button',{name:'Copia solo il testo',exact:true}).click();assert.equal((await page.evaluate(()=>window.__copied)).replace(/\r\n/g,'\n'),body);
    await page.getByRole('button',{name:'Copia email completa',exact:true}).click();assert.match(await page.evaluate(()=>window.__copied),/^A: cambioturno@alilaguna.it/);
    await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied');}}});});
    await page.getByRole('button',{name:'Copia email completa',exact:true}).click();await page.getByRole('button',{name:'Copia solo il testo',exact:true}).click();assert.equal(await mailArea.count(),1);assert.equal(await mailArea.inputValue(),body);
    await page.screenshot({path:path.join(output,width+'-'+theme+'-email.png')});
    await page.locator('#swap-review-cancel').click();
    assert.deepEqual(db.prepare('SELECT user_id,shift_date,code,paid_minutes FROM personal_shifts WHERE user_id IN (?,?) ORDER BY user_id,shift_date').all(u,other),before);
    await refreshFromFocus(p2);await p2.locator('[data-practice=active]').click();await card2.waitFor();assert.equal(await card2.getByRole('button',{name:'Ho inviato l’email e confermo il cambio',exact:true}).count(),0);
    await card.getByRole('button',{name:'Ho inviato l’email e confermo il cambio',exact:true}).click();await page.locator('#swap-review-modal').waitFor();
    assert.match(await page.locator('#swap-review-data').innerText(),/Utente Test/);assert.match(await page.locator('#swap-review-data').innerText(),/Collega Test/);
    assert.match(await page.locator('#swap-review-note').innerText(),/Con questa conferma aggiorni entrambi i calendari/);
    await page.screenshot({path:path.join(output,width+'-'+theme+'-conferma-finale.png')});
    const review=page.locator('#swap-review-modal');
    await review.getByRole('button',{name:'Modifica indennità',exact:true}).click();
    const extraDialog=page.getByRole('dialog',{name:'Modifica indennità',exact:true});
    const auto=extraDialog.getByRole('checkbox',{name:'Indennità automatiche',exact:true}).first();
    await auto.uncheck();
    await page.keyboard.press('Escape');await extraDialog.waitFor({state:'hidden'});
    assert.equal(await review.locator('.swap-bundle-comparison').isHidden(),true);
    assert.equal(await page.locator('#swap-review-confirm').isDisabled(),true);
    await review.getByRole('button',{name:'Aggiorna riepilogo',exact:true}).click();
    await review.locator('.swap-bundle-comparison').waitFor({state:'visible'});
    assert.equal(await page.locator('#swap-review-confirm').isEnabled(),true);
    await page.locator('#swap-review-confirm').click();await page.locator('#swap-review-modal').waitFor({state:'hidden'});
    await refreshFromFocus(p2);
    await p2.locator('[data-practice=closed]').click();await card2.getByText('Calendari aggiornati',{exact:true}).waitFor();
    const result=db.prepare('SELECT status,revision FROM shift_swap_threads WHERE id=?').get(tid);assert.deepEqual(result,{status:'completed',revision:2});
    assert.equal(db.prepare("SELECT code FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-08'").get(u).code,'LAA2');
    assert.equal(db.prepare("SELECT code FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-11'").get(other).code,'LAA2');
    for(const ctx of [context,peer]){
     const month=await (await ctx.request.get(base+'/api/shifts?from=2026-12-01&to=2026-12-31&detail=1')).json(),annual=await (await ctx.request.get(base+'/api/shifts/annual?year=2026')).json();assert.deepEqual(month.totals,annual.months.find(m=>m.date==='2026-12-01').totals);
    }
    console.log('BUNDLE_BROWSER_ATOMIC_OK');
   }finally{await peer.close();}
  }else{
   await page.locator('#swap-review-cancel').click();await entry.getByRole('button',{name:'Annulla',exact:true}).click();
   await page.goto(base+'/?view=turni');await page.locator('#shift-calendar [data-date="2026-12-08"] .shift-chip').click();assert.equal(await page.locator('#shift-preview-swap-actions button').count(),1);await page.locator('#shift-preview-swap-start').click();
   await entry.waitFor();assert.match(await entry.innerText(),/08\/12\/2026/);await audit('calendar-entry');
  }
  assert.deepEqual(errors,[],'uncaught browser errors');
  console.log('SWAP_SHEETS_OK',width,theme);console.log('BUNDLE_GEOMETRY_OK',width,theme);
  await context.close();
 }
 // Nuove identità isolate: il collega non condivide alcuna giornata, ma è reperibile.
 const a=insert.run('SWREST','Riposo','Esempio','swap-rest@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
 const b=insert.run('SWPRIVATE','Privato','Esempio','swap-private@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
 for(const id of [a,b]){
  db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
  recordSwapConsent(id,'accept',swapPolicy.version,swapPolicyHash);recordContactConsent(id,'accept',contactPolicy.version,contactPolicyHash);
 }
 insertShift.run(a,'2026-12-09','Riposo','rest','00:00','00:00',0,'');
 insertShift.run(a,'2026-12-12','LAA2','work','10:15','18:10',445,'');
 insertShift.run(a,'2026-12-15','Riposo compensativo','comp_rest','00:00','00:00',0,'');
 insertShift.run(a,'2026-12-17','LAA1','work','06:15','12:45',390,'');
 insertShift.run(a,'2026-12-18','Ferie','vacation','00:00','00:00',0,'');
 insertShift.run(b,'2026-12-09','LAA1','work','06:15','12:45',390,'');
 insertShift.run(b,'2026-12-12','Riposo compensativo','comp_rest','00:00','00:00',0,'');
 insertShift.run(b,'2026-12-15','LAA2','work','10:15','18:10',445,'');
 insertShift.run(b,'2026-12-17','Riposo','rest','00:00','00:00',0,'');
 const restCtx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'});
 try{
  await restCtx.addInitScript(date=>{const Native=Date;globalThis.Date=class extends Native{constructor(...a){super(...(a.length?a:[date]));}static now(){return date;}};},date);
  await mockShell(restCtx);assert.equal((await restCtx.request.post(base+'/api/auth/login',{data:{matricola:'SWREST',password:'Password!8'}})).status(),200);
  const p=await restCtx.newPage();p.setDefaultTimeout(15000);
  await p.goto(base+'/?view=turni');await p.locator('#shift-calendar [data-date="2026-12-09"] .shift-chip').click();await p.locator('#shift-preview-swap-start').click();
  const entry=p.locator('#swap-bundle-panel');await entry.getByRole('button',{name:/Proponi a un collega/}).click();await entry.getByRole('button',{name:'Privato Esempio',exact:true}).click();
  const pair=entry.locator('[data-pair-index="0"]');await pair.waitFor();assert.equal(await pair.locator('[data-date-mode=two]').getAttribute('aria-pressed'),'true');
  const fields=pair.locator('.swap-bundle-choice');assert.match(await fields.nth(0).innerText(),/09\/12\/2026 · R/);assert.match(await fields.nth(1).innerText(),/Scegli una data/);assert.match(await pair.innerText(),/Turno da indicare dal collega/);
  await p.screenshot({path:path.join(output,'390-dark-two-dates-before.png'),fullPage:true});
  await fields.nth(0).click();const opts=p.locator('.swap-sheet-overlay .swap-bundle-choices');
  assert.match(await opts.innerText(),/09\/12\/2026 · R/);assert.match(await opts.innerText(),/15\/12\/2026 · RC/);assert.doesNotMatch(await opts.innerText(),/18\/12\/2026/);
  await opts.getByRole('button').filter({hasText:'15/12/2026'}).click();assert.match(await fields.nth(1).innerText(),/Scegli una data/);
  await fields.nth(0).click();await opts.getByRole('button').filter({hasText:'09/12/2026'}).click();
  await fields.nth(1).click();await opts.getByRole('button').filter({hasText:'12/12/2026'}).click();
  assert.match(await pair.innerText(),/Il tuo riposo passa dal 09\/12\/2026 al 12\/12\/2026/);
  assert.match(await pair.innerText(),/Riposo del collega da indicare/);
  await p.screenshot({path:path.join(output,'390-dark-two-dates-selected.png'),fullPage:true});
  const rows=()=>db.prepare('SELECT * FROM personal_shifts WHERE user_id IN (?,?) ORDER BY user_id,shift_date').all(a,b),before=rows();
  await entry.getByRole('button',{name:'Verifica proposta',exact:true}).click();await p.locator('#swap-review-modal').waitFor();
  assert.match(await p.locator('#swap-review-note').innerText(),/completare i turni mancanti/);assert.deepEqual(rows(),before);
  await p.locator('#swap-review-confirm').click();await p.locator('#swap-editor').waitFor({state:'hidden'});assert.deepEqual(rows(),before);
  console.log('TWO_DATE_UNSHARED_OK: R/RC reali, ingresso dal Calendario, seconda data vuota, dati privati non dedotti, proposta senza scritture calendario');
 }finally{await restCtx.close();}

 // DA ASS: real browser save, detail, shared roster, acceptance and final update.
 const daA=insert.run('SWDAA','Demo','Assegnazione','da-a@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
 const daB=insert.run('SWDAB','Demo','Collega','da-b@example.invalid',bcrypt.hashSync('Password!8',4)).lastInsertRowid;
 for(const id of [daA,daB]){
  db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,'calendar','accept',policies.calendar.version,policyHash('calendar'),JSON.stringify(policies.calendar));
  recordSwapConsent(id,'accept',swapPolicy.version,swapPolicyHash);recordContactConsent(id,'accept',contactPolicy.version,contactPolicyHash);
 }
 insertShift.run(daB,'2026-12-10','LAA2','work','10:15','18:10',445,'');
 const contexts=[];
 try{
  for(const [matricola,theme] of [['SWDAA','dark'],['SWDAB','light']]){
   const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:theme,serviceWorkers:'block'});contexts.push(ctx);
   await ctx.addInitScript(date=>{const Native=Date;globalThis.Date=class extends Native{constructor(...a){super(...(a.length?a:[date]));}static now(){return date;}};},date);
   await mockShell(ctx);assert.equal((await ctx.request.post(base+'/api/auth/login',{data:{matricola,password:'Password!8'}})).status(),200);
  }
  const pa=await contexts[0].newPage(),pb=await contexts[1].newPage();pa.setDefaultTimeout(15000);pb.setDefaultTimeout(15000);
  await pa.goto(base+'/?view=turni');
  await pa.locator('#shift-add').click();
  await pa.locator('#shift-date').fill('10/12/2026');await pa.locator('#shift-date').dispatchEvent('change');
  await pa.locator('#shift-code').fill('DA ASS');await pa.locator('#shift-code-options').getByRole('option',{name:'DA ASS · Da assegnare',exact:true}).click();
  assert.equal(await pa.locator('#shift-start').isHidden(),true);assert.equal(await pa.locator('#shift-end').isHidden(),true);assert.equal(await pa.locator('#shift-paid').isHidden(),true);
  await pa.locator('#shift-assignment-status').waitFor();
  await pa.screenshot({path:path.join(output,'da-ass-editor.png'),fullPage:true});
  await pa.locator('#shift-form').getByRole('button',{name:'Salva turno',exact:true}).click();await pa.locator('#shift-review-modal').waitFor();
  assert.match(await pa.locator('#shift-review-data').innerText(),/Orario da assegnare/);
  await pa.locator('#shift-review-confirm').click();await pa.locator('#shift-review-modal').waitFor({state:'hidden'});
  const chip=page=>page.locator('#shift-calendar [data-date="2026-12-10"] .shift-chip');
  await chip(pa).waitFor();assert.match(await chip(pa).innerText(),/DA ASS/);
  await chip(pa).click();await pa.locator('#shift-detail').getByText('Orario da assegnare',{exact:true}).waitFor();assert.equal(await pa.locator('#shift-report-missing').isHidden(),true);
  await pa.screenshot({path:path.join(output,'da-ass-calendario.png'),fullPage:true});
  rosterChoice(daB,{choice:'accept',version:rosterPolicy.version,hash:rosterPolicyHash});
  await pa.locator('#shift-preview-swap-start').click();
  const daEntry=pa.locator('#swap-bundle-panel');await daEntry.getByRole('button',{name:/Proponi a un collega/}).click();await daEntry.getByRole('button',{name:'Demo Collega',exact:true}).click();
  await daEntry.getByRole('button',{name:'Verifica proposta',exact:true}).click();await pa.locator('#swap-review-modal').waitFor();
  assert.match(await pa.locator('#swap-review-comparison').innerText(),/DA ASS/);assert.match(await pa.locator('#swap-review-comparison').innerText(),/Orario da assegnare/);
  await pa.screenshot({path:path.join(output,'da-ass-riepilogo-cambio.png'),fullPage:true});
  await pa.locator('#swap-review-confirm').click();await pa.locator('#swap-editor').waitFor({state:'hidden'});
  const tid=db.prepare('SELECT id FROM shift_swap_threads WHERE a_id=? AND b_id=?').get(daA,daB).id;
  await pb.goto(base+'/cambi');await pb.locator('#swap-main').waitFor();await pb.locator('#swap-tab-mine').click();
  const otherCard=pb.locator('[data-proposal-id="'+tid+'"]');await otherCard.getByRole('button',{name:'Controlla e accetta',exact:true}).click();await pb.locator('#swap-review-confirm').click();await pb.locator('#swap-review-modal').waitFor({state:'hidden'});
  await refreshFromFocus(pa);await pa.locator('[data-practice=todo]').click();
  const ownCard=pa.locator('[data-proposal-id="'+tid+'"]');await ownCard.getByRole('button',{name:'Prepara email',exact:true}).click();assert.match(await pa.locator('#swap-review-comparison textarea').inputValue(),/DA ASS \(orario da assegnare\)/);
  await pa.locator('#swap-review-cancel').click();await ownCard.getByRole('button',{name:'Ho inviato l’email e confermo il cambio',exact:true}).click();await pa.locator('#swap-review-modal').waitFor();
  await pa.locator('#swap-review-confirm').click();await pa.locator('#swap-review-modal').waitFor({state:'hidden'});
  for(const [page,code,file] of [[pa,'LAA2','da-ass-calendario-cedente.png'],[pb,'DA ASS','da-ass-calendario-ricevente.png']]){
   await page.goto(base+'/?view=turni');await chip(page).waitFor();assert.match(await chip(page).innerText(),new RegExp(code));await chip(page).click();await page.screenshot({path:path.join(output,file),fullPage:true});
  }
  const received=db.prepare('SELECT code,start_time,end_time,paid_minutes FROM personal_shifts WHERE user_id=? AND shift_date=?').get(daB,'2026-12-10');
  assert.deepEqual(received,{code:'DA ASS',start_time:null,end_time:null,paid_minutes:null});
  await pb.locator('#shift-preview-edit').click();await pb.locator('#shift-code').fill('LAA2');await pb.locator('#shift-code-options').getByRole('option').filter({hasText:'LAA2'}).first().click();assert.equal(await pb.locator('#shift-start').isVisible(),true);assert.equal(await pb.locator('#shift-start').inputValue(),'10:15');
  await pb.locator('#shift-form').getByRole('button',{name:'Salva turno',exact:true}).click();
  await pb.locator('#shift-review-modal').waitFor();
  assert.match(await pb.locator('#shift-review-data').innerText(),/LAA2/);
  await pb.locator('#shift-review-confirm').click();await pb.locator('#shift-review-modal').waitFor({state:'hidden'});
  await chip(pb).waitFor();assert.match(await chip(pb).innerText(),/LAA2/);
  assert.equal(db.prepare("SELECT count(*) n FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-10'").get(daB).n,1);
  assert.equal(db.prepare("SELECT start_time FROM personal_shifts WHERE user_id=? AND shift_date='2026-12-10'").get(daB).start_time,'10:15');
  // Additional paths using real browser controls, not synthetic response payloads.
  insertShift.run(daA,'2026-12-14','DA ASS','work',null,null,null,'');
  insertShift.run(daB,'2026-12-14','LAA2','work','10:15','18:10',445,'');
  insertShift.run(daA,'2026-12-18','LAA2','work','10:15','18:10',445,'');
  insertShift.run(daB,'2026-12-18','DA ASS','work',null,null,null,'');
  const {syncAutoRoster}=await import('../src/services/shift-swaps.service.js');
  syncAutoRoster(daB);
  await pa.goto(base+'/?view=turni');
  await pa.locator('#shift-calendar [data-date="2026-12-14"] .shift-chip').click();await pa.locator('#shift-preview-swap-start').click();
  await daEntry.getByRole('button',{name:/Offri un turno/}).click();await pa.locator('#swap-form').waitFor();
  await pa.locator('#swap-entry-summary').getByText(/DA ASS/).waitFor();
  assert.equal(await pa.locator('#swap-offer-start-wrap').isHidden(),true);
  await pa.locator('#swap-submit').click();await pa.locator('#swap-review-modal').waitFor();
  assert.match(await pa.locator('#swap-review-data').innerText(),/DA ASS \(orario da assegnare\)/);
  await pa.locator('#swap-review-confirm').click();await pa.locator('#swap-editor').waitFor({state:'hidden'});
  const boardId=db.prepare("SELECT id FROM shift_swap_requests WHERE owner_id=? AND json_extract(offer_json,'$.from')='2026-12-14'").get(daA).id;
  await pa.goto(base+'/cambi?richiesta='+boardId);const copy=pa.getByRole('button',{name:'Copia per WhatsApp',exact:true});await copy.waitFor();
  await pa.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__daCopy=text;}}});});
  await copy.click();assert.match(await pa.evaluate(()=>window.__daCopy),/DA ASS \(orario da assegnare\)/);
  await pb.goto(base+'/cambi?richiesta='+boardId);await pb.getByRole('button',{name:'Proponi cambio',exact:true}).click();
  const boardEntry=pb.locator('#swap-bundle-panel');await boardEntry.getByRole('button',{name:'Verifica proposta',exact:true}).click();await pb.locator('#swap-review-modal').waitFor();
  assert.match(await pb.locator('#swap-review-comparison').innerText(),/DA ASS/);await pb.screenshot({path:path.join(output,'da-ass-bacheca-ricevi.png'),fullPage:true});
  await pb.locator('#swap-review-cancel').click();await boardEntry.getByRole('button',{name:'Annulla',exact:true}).click();
  await pa.goto(base+'/cambi');await pa.locator('#swap-tab-roster').click();await pa.locator('[data-roster-mode=month]').click();
  const pendingCell=pa.getByRole('button',{name:/Proponi cambio con Demo Collega il 18\/12\/2026, DA ASS/});
  await pendingCell.waitFor();assert.ok(await pendingCell.isEnabled());
  await pa.locator('#swap-roster-filters-open').click();await pa.locator('#swap-roster-start').fill('06:00');await pa.locator('#swap-roster-start').dispatchEvent('change');
  await pa.locator('.swap-sheet-footer').getByRole('button',{name:'Chiudi',exact:true}).click();assert.equal(await pendingCell.isEnabled(),false);
  await pa.locator('#swap-roster-filters-open').click();await pa.locator('#swap-roster-clear-filters').click();await pa.locator('.swap-sheet-footer').getByRole('button',{name:'Chiudi',exact:true}).click();
  assert.equal(await pendingCell.isEnabled(),true);await pendingCell.click();
  await daEntry.getByRole('button',{name:'Verifica proposta',exact:true}).click();await pa.locator('#swap-review-modal').waitFor();
  assert.match(await pa.locator('#swap-review-comparison').innerText(),/DA ASS/);await pa.screenshot({path:path.join(output,'da-ass-prospetto-ricevi.png'),fullPage:true});
  console.log('DA_ASS_BROWSER_OK');
 }finally{for(const ctx of contexts)await ctx.close();}
 console.log('SWAP_BROWSER_OK: 8 viewport/theme combinations, privacy, shared roster, single calendar action, three entry modes, multiple exchanges, revised acceptance and two-calendar transaction');
}finally{await browser.close();await new Promise(r=>server.close(r));db.close();await rm(dir,{recursive:true,force:true});}
