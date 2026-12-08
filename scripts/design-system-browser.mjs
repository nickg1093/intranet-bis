import {pickChoice} from './browser-choice.mjs';
// Reproducible viewport-only before/after screenshots. Synthetic loopback only.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';
const after=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135',before=process.env.REVIEW_BASELINE_URL;
for(const url of [after,before].filter(Boolean))assert.equal(new URL(url).hostname,'127.0.0.1');
const output=path.resolve('work/design-system-browser');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});
const results=[],failures=[],captures=new Map();
const fixture={records:[{id:'qa1',source:'laguna',number:'77/2026',description:'Ordinanza simulata per collaudo grafico',url:'https://www.autoritalaguna.it/ordinanze/',analysis:{zones:['San Marco']}}],sources:[{id:'laguna',name:'Autorità per la Laguna',status:'indice acquisito'}],lastSuccess:Date.parse('2026-11-24T09:00:00Z'),partial:true};
const widths=[320,390,430,1280],themes=['light','dark'],sizes=[100,200];
function check(ok,label,details={}){if(!ok)failures.push({label,...details});}
async function photograph(page,version,key,label){
 const filename=version+'-'+key+'-'+label+'.png';await page.screenshot({path:path.join(output,filename),fullPage:false});
 captures.set(version+'/'+key+'/'+label,filename);
}
async function waitReady(page,account){
 await page.waitForFunction(account=>document.getElementById('prof-mat')?.textContent===account,account);
 await page.locator('#ui-loading').waitFor({state:'hidden'});
}
async function visit(page,url,view,zoom,account){
 await page.goto(url+'/');await waitReady(page,account);
 await page.evaluate(zoom=>document.documentElement.style.fontSize=zoom+'%',zoom);
 if(view){
  const button=view==='cambi'?page.locator('#home-cambi'):page.locator('[data-open-view="'+view+'"]').first();
  await button.click();await page.locator('.app-view[data-view="'+view+'"]').waitFor({state:'visible'});
 }
 await page.locator('#ui-loading').waitFor({state:'hidden'});
}
async function geometry(page,selector,strict,key,label){
 const data=await page.evaluate(selector=>{
  const root=document.documentElement;
  const nodes=[...document.querySelectorAll(selector)].filter(n=>n.getClientRects().length&&!n.hidden);
  const controls=nodes.map(e=>{
   const style=getComputedStyle(e),r=e.getBoundingClientRect(),words=[];
   const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let t;
   while(t=walker.nextNode()){
    if(!t.parentElement.getClientRects().length||t.parentElement.closest('svg,[aria-hidden=true]'))continue;
    for(const word of t.textContent.matchAll(/\S+/g)){
     const range=document.createRange();range.setStart(t,word.index);range.setEnd(t,word.index+word[0].length);
     const rects=[...range.getClientRects()].filter(x=>x.width>0);
     if(rects.length>1||rects.some(x=>x.left<r.left-1||x.right>r.right+1))words.push(word[0]);
    }
   }
   return {id:e.id||e.dataset.period,text:e.textContent.trim(),font:style.fontSize,weight:style.fontWeight,radius:style.borderRadius,padding:style.padding,icon:e.querySelector('svg')?getComputedStyle(e.querySelector('svg')).width:null,height:r.height,width:r.width,broken:words,scroll:e.scrollWidth,client:e.clientWidth,selected:e.getAttribute('aria-selected')||e.getAttribute('aria-pressed')};
  });
  const overflow=root.scrollWidth>root.clientWidth+1?[...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length&&!e.closest('svg')&&e.getBoundingClientRect().right>root.clientWidth+1).slice(0,20).map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {id:e.id,tag:e.tagName,cls:typeof e.className==='string'?e.className:'',right:Math.round(r.right),width:Math.round(r.width),scroll:e.scrollWidth,client:e.clientWidth,whiteSpace:s.whiteSpace,display:s.display};}):[];
  return {inner:innerWidth,client:root.clientWidth,scroll:root.scrollWidth,controls,rootFont:getComputedStyle(root).fontSize,overflow};
 },selector);
 results.push({key,label,version:strict?'dopo':'prima',...data});
 if(strict){
  check(data.scroll<=data.client+1&&data.inner<=data.client+1,key+' '+label+' viewport',data);
  for(const c of data.controls)check(c.height>=44&&c.width>=44&&c.broken.length===0&&c.scroll<=c.client+1&&Math.abs(parseFloat(c.font)-parseFloat(data.rootFont)*.875)<.2,key+' '+label+' tab '+c.id,c);
 }
 return data;
}
async function tap(page,locator,strict,label){
 await page.locator('#ui-loading').waitFor({state:'hidden'});
 await locator.scrollIntoViewIfNeeded();
 // Let layout settle after navigation and screenshot capture; retain the hit check.
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const data=await locator.evaluate(e=>{
  const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  return {hit:hit===e||e.contains(hit),x:r.x,y:r.y,width:r.width,height:r.height,viewport:innerHeight};
 });
 if(strict)check(data.hit&&data.y>=-1&&data.y+data.height<=data.viewport+1,label+' hit target',data);
 if(data.hit)await locator.click();
 return data.hit;
}
async function detailCheck(page,version,key,id,triggerSelector,label){
 const strict=version==='dopo',button=page.locator(triggerSelector).first();
 if(!await button.count())return;
 await button.scrollIntoViewIfNeeded();
 const y=await page.evaluate(()=>scrollY);
 await button.click();
 const win=page.locator('#'+id);await win.waitFor({state:'visible'});
 await photograph(page,version,key,label);
 if(strict){
  check(await win.evaluate(e=>e.open&&e.matches(':modal')),key+' '+label+' modal');
  check(await win.locator('header use').getAttribute('href')==='/icons/sprite.svg#i-close',key+' '+label+' close sprite');
  check(await button.locator('use').getAttribute('href')==='/icons/sprite.svg#i-external',key+' '+label+' sources sprite');
  await page.keyboard.press('Tab');check(await win.evaluate(e=>e.contains(document.activeElement)),key+' '+label+' keyboard containment');
  check(await win.evaluate(e=>{const before=document.activeElement;document.querySelector('.nav-section-actions .ibtn')?.focus();return document.activeElement===before&&e.contains(document.activeElement);}),key+' '+label+' background inert');
  check(await page.evaluate(()=>getComputedStyle(document.documentElement).overflowY==='hidden'),key+' '+label+' background scroll lock');
  await page.goBack();await win.waitFor({state:'hidden'});
  check(await button.evaluate(e=>e===document.activeElement),key+' '+label+' focus restored');
  check(Math.abs(await page.evaluate(()=>scrollY)-y)<=2,key+' '+label+' scroll restored');
 }else{await page.keyboard.press('Escape');await win.waitFor({state:'hidden'});}
}
async function run(version,url,width,theme,zoom){
 const strict=version==='dopo',key=width+'-'+theme+'-'+zoom;
 const matricola='QA'+String(widths.indexOf(width)*4+themes.indexOf(theme)*2+sizes.indexOf(zoom)+1).padStart(2,'0');
 const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,colorScheme:theme,isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
 const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>{if(strict)failures.push({label:key+' JavaScript',message:e.message});});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await context.route(u=>u.pathname==='/api/ordinances',route=>route.fulfill({json:fixture}));
  assert.equal((await context.request.post(url+'/api/auth/login',{data:{matricola,password:'DemoPassword!8'}})).status(),200);
  const account=await (await context.request.get(url+'/api/auth/me')).json();
  assert.equal((await context.request.put(url+'/api/preferences/theme',{data:{account_id:account.id,theme}})).status(),200);
  await visit(page,url,'orari',zoom,matricola);await page.locator('#schedule-tab-transit').waitFor();
  await geometry(page,'.schedule-tabs button',strict,key,'Orari');
  if(strict){
   const nav=page.locator('#nav-section-actions');check(await nav.isVisible(),key+' section navigation visible');
   for(const id of ['btn-back','btn-home']){const g=await page.locator('#'+id).evaluate(e=>{const r=e.getBoundingClientRect(),brand=e.closest('.nav-leading').querySelector('.nav-brand').getBoundingClientRect(),actions=e.closest('.top-nav').querySelector('.nav-actions').getBoundingClientRect();return {width:r.width,height:r.height,afterLogo:r.left>=brand.right-1,beforeActions:r.right<=actions.left+1}});check(g.width>=44&&g.height>=44&&g.afterLogo&&g.beforeActions,key+' left navigation '+id,g);}
   check(await page.locator('.nav-brand').evaluate(e=>!e.closest('a,button')&&!e.hasAttribute('tabindex')),key+' passive logo');
   if(width===320){check(await page.locator('.top-nav').getAttribute('data-compact')==='true',key+' compact menu');await page.locator('#nav-more summary').click();check(await page.locator('#nav-more-actions #btn-profile').isVisible(),key+' compact profile');await page.keyboard.press('Escape');}
  }
  await page.evaluate(()=>window.scrollTo(0,0));await photograph(page,version,key,'orari');
  const nav=page.locator('.schedule-tabs'),link=page.locator('#schedule-open-ordinances');
  if(strict)check(await link.evaluate(e=>e.closest('.schedule-toolbar')!==null&&!e.closest('[role=tabpanel]')),key+' Ordinanze close to navigation');
  await page.evaluate(()=>window.scrollBy(0,150));await photograph(page,version,key,'orari-scroll');
  for(const id of ['schedule-tab-list','schedule-tab-assignments','schedule-tab-map','schedule-tab-transit']){
   const tab=page.locator('#'+id);if(await tap(page,tab,strict,key+' '+id)&&strict)check(await tab.getAttribute('aria-selected')==='true',key+' '+id+' selection');
  }
  await page.locator('#ui-loading').waitFor({state:'hidden'});
  if(await tap(page,link,strict,key+' ordinance link')){
   await page.waitForURL(/\/ordinanze\?from=orari/);
  }else await page.goto(url+'/ordinanze');
  await page.evaluate(zoom=>document.documentElement.style.fontSize=zoom+'%',zoom);
  await page.locator('#ordinances-list article').first().waitFor();
  await geometry(page,'.ordinances-tabs button',strict,key,'Ordinanze');
  await photograph(page,version,key,'ordinanze');
  if(strict||await page.locator('[data-detail-dialog="ordinances-sources-dialog"]').count())await detailCheck(page,version,key,'ordinances-sources-dialog','[data-detail-dialog="ordinances-sources-dialog"]','fonti-ordinanze');
  else{const notes=page.locator('details.meteo-sources-details').first();await notes.locator('summary').click();await photograph(page,version,key,'fonti-ordinanze');}
  for(const tab of await page.locator('.ordinances-tabs button').all())if(await tap(page,tab,strict,key+' ordinance tab')&&strict)check(await tab.getAttribute('aria-pressed')==='true',key+' ordinance selection');
  const filter=page.locator('#ordinances-filter-toggle');await filter.scrollIntoViewIfNeeded();await photograph(page,version,key,'ordinanze-filtri');
  const ordIcon=await filter.locator('use').getAttribute('href'),ordStyle=await filter.evaluate(e=>{const s=getComputedStyle(e);return [s.fontSize,s.fontWeight,s.borderRadius,s.minHeight,s.gap]});
  await tap(page,filter,strict,key+' Ordinanze filters');
  if(strict)check(await page.locator('#ordinances-filters').isVisible(),key+' Ordinanze filters opened');
  await visit(page,url,'cambi',zoom,matricola);await page.locator('#swap-new:enabled').waitFor();
  await geometry(page,'.swap-tabs button',strict,key,'Cambi');
  const swapFilter=page.locator('#swap-filter-toggle');await swapFilter.scrollIntoViewIfNeeded();await photograph(page,version,key,'cambi-filtri');
  if(strict){
   const icon=await swapFilter.locator('use').getAttribute('href');check(icon===ordIcon&&icon.endsWith('#i-filter'),key+' shared filter SVG',{icon,ordIcon});
   const style=await swapFilter.evaluate(e=>{const s=getComputedStyle(e);return [s.fontSize,s.fontWeight,s.borderRadius,s.minHeight,s.gap]});check(JSON.stringify(style)===JSON.stringify(ordStyle),key+' shared filter metrics',{style,ordStyle});
  }
  await tap(page,page.locator('#swap-tab-roster'),strict,key+' Prospetto tab');
  await page.locator('#swap-roster-filters-open').waitFor();
  await tap(page,page.locator('#swap-roster-filters-open'),strict,key+' Prospetto filters');
  const sheet=page.locator('.swap-sheet-overlay');await sheet.waitFor();
  await photograph(page,version,key,'prospetto-orari');
  for(const id of ['swap-roster-start','swap-roster-start-before','swap-roster-end']){
   const input=page.locator('#'+id),trigger=page.locator('#'+id+' + .shift-picker-trigger');
   const g=await input.evaluate(e=>{const a=e.getBoundingClientRect(),b=e.nextElementSibling.getBoundingClientRect();return {a:{x:a.x,y:a.y,w:a.width,h:a.height},b:{x:b.x,y:b.y,w:b.width,h:b.height}};});
   if(strict)check(Math.abs(g.a.y-g.b.y)<1&&Math.abs(g.a.h-g.b.h)<1&&Math.abs(g.a.x+g.a.w-g.b.x)<1.5&&g.b.w>=44,key+' integrated picker '+id,g);
   if(strict&&await tap(page,trigger,true,key+' picker '+id)){await page.locator('#picker-'+id).waitFor({state:'visible'});await page.keyboard.press('Escape');await page.locator('#picker-'+id).waitFor({state:'hidden'});}
  }
  await page.keyboard.press('Escape');await sheet.waitFor({state:'hidden'});
  for(const view of ['visibilita','marea']){
   await visit(page,url,view,zoom,matricola);
   if(view==='visibilita'){
    if(strict){
     await detailCheck(page,version,key,'meteo-sources-dialog','[data-detail-dialog="meteo-sources-dialog"]','fonti-meteo');
     const sourceLabels=await page.locator('#meteo-sources-dialog strong').allTextContents();check(['Visibilità: ','Vento: ','Altri dati: '].every(label=>sourceLabels.includes(label)),key+' source metric labels');
     const card=page.locator('[data-reading-key^="visibilita:"]').first();await card.scrollIntoViewIfNeeded();const y=await page.evaluate(()=>scrollY),reading=await card.getAttribute('data-reading-key');
     await card.click();const win=page.locator('#meteo-history-dialog');await win.waitFor({state:'visible'});const root=win.locator('#meteo-history-visibilita');
     await root.locator('.meteo-history-svg').waitFor();check(await root.locator('[data-field=station]').inputValue()===reading.slice('visibilita:'.length),key+' history correct station');await photograph(page,version,key,'storico-meteo');
     await pickChoice(page,'meteo-history-visibilita-hours','6');await root.locator('[data-history-status]').filter({hasText:'ultime 6 ore'}).waitFor();
     await root.locator('[data-mode=table]').click();await root.locator('.meteo-history-table').waitFor();
     await page.keyboard.press('Escape');await win.waitFor({state:'hidden'});check(Math.abs(await page.evaluate(()=>scrollY)-y)<=2,key+' history scroll');check(await card.evaluate(e=>e===document.activeElement),key+' history focus');
     if(width===390&&theme==='dark'&&zoom===100){
      const historyUrl='**/api/visibility/history?*';
      let slow=false;const handler=async route=>{const q=new URL(route.request().url()).searchParams;const station=q.get('station');if(station==='Marittima'){slow=true;await new Promise(r=>setTimeout(r,700));}const body={metric:q.get('metric'),station,hours:Number(q.get('hours')),unit:'m',points:[{time:'2026-11-24T08:55:00Z',value:station==='Marittima'?111:222}]};if(station==='LIPZ · Marco Polo')body.points=[];if(station==="Sant'Andrea")return route.fulfill({status:503,json:{error:'fixture'}}).catch(()=>{});return route.fulfill({json:body}).catch(()=>{});};
      await page.route(historyUrl,handler);await card.click();await root.locator('[data-history-status]').filter({hasText:'Misurazioni salvate'}).waitFor();
      const select=root.locator('[data-field=station]');await pickChoice(page,'meteo-history-visibilita-station','Marittima');check(await root.locator('[data-history-visual]').evaluate(e=>e.childElementCount===0),key+' previous history cleared');await pickChoice(page,'meteo-history-visibilita-station','San Servolo');await root.locator('[data-history-status]').filter({hasText:'Misurazioni salvate'}).waitFor();await page.waitForTimeout(800);
      check(slow&&!(await root.locator('[data-history-visual]').innerText()).includes('111'),key+' stale response excluded');await pickChoice(page,'meteo-history-visibilita-station',"Sant'Andrea");await root.locator('[data-history-status]').filter({hasText:'Impossibile recuperare'}).waitFor();check(await root.locator('[data-history-visual]').evaluate(e=>e.childElementCount===0),key+' error clears history');await pickChoice(page,'meteo-history-visibilita-station','LIPZ · Marco Polo');await root.locator('.meteo-history-empty').waitFor();await win.getByRole('button',{name:'Chiudi',exact:true}).click();await win.waitFor({state:'hidden'});await page.unroute(historyUrl,handler);
      const second=page.locator('[data-reading-key="visibilita:Marittima"]');await second.click();await root.locator('[data-history-status]').filter({hasText:'Misurazioni salvate'}).waitFor();check(await root.locator('[data-field=station]').inputValue()==='Marittima',key+' history from second sensor');await page.keyboard.press('Escape');await win.waitFor({state:'hidden'});
     }
    }else if(await page.locator('[data-detail-dialog="meteo-sources-dialog"]').count()){
     await detailCheck(page,version,key,'meteo-sources-dialog','[data-detail-dialog="meteo-sources-dialog"]','fonti-meteo');
     await page.locator('[data-reading-key^="visibilita:"]').first().click();const win=page.locator('#meteo-history-dialog');await win.waitFor();await win.locator('.meteo-history-svg').waitFor();await photograph(page,version,key,'storico-meteo');await page.keyboard.press('Escape');await win.waitFor({state:'hidden'});
    }else{await page.locator('.ux-source-checks summary').click();await photograph(page,version,key,'fonti-meteo');await page.locator('[data-reading-key^="visibilita:"]').first().click();await page.locator('#meteo-history-visibilita').waitFor();await page.locator('#meteo-history-visibilita .meteo-history-svg').waitFor();await photograph(page,version,key,'storico-meteo');}
   }else{
    await page.locator('#tide-chart-svg').scrollIntoViewIfNeeded();await photograph(page,version,key,'grafico-marea');
    if(strict){await detailCheck(page,version,key,'tide-sources-dialog','[data-detail-dialog="tide-sources-dialog"]','fonti-marea');await pickChoice(page,'tide-interval','48');await page.locator('[data-detail-dialog="tide-enlarge-dialog"]').click();await page.locator('#tide-enlarge-dialog[open] #zoom-tide-chart-svg').waitFor();check(await page.locator('.app-view[data-view=marea] #tide-chart-svg').count()===1,key+' main tide chart stays in its section');check(await page.locator('#tide-interval').inputValue()==='48',key+' tide enlarge interval');await photograph(page,version,key,'marea-ingrandita');await page.keyboard.press('Escape');await page.locator('#tide-enlarge-dialog').waitFor({state:'hidden'});check(await page.locator('.app-view[data-view=marea] #tide-chart-svg').isVisible()&&await page.locator('#tide-interval').inputValue()==='48',key+' tide chart restored');}
    else if(await page.locator('[data-detail-dialog="tide-sources-dialog"]').count())await detailCheck(page,version,key,'tide-sources-dialog','[data-detail-dialog="tide-sources-dialog"]','fonti-marea');
    else{await page.locator('.tide-data-notes summary').click();await photograph(page,version,key,'fonti-marea');}
   }
  }
  if(strict){
   for(const view of ['visibilita','marea','flotta','turni']){
    await visit(page,url,view,zoom,matricola);await geometry(page,'.app-view[data-view="'+view+'"] [role=tab]',true,key,view);
    await photograph(page,version,key,view);
   }
   await visit(page,url,null,zoom,matricola);check(await page.locator('#btn-back').isHidden()&&await page.locator('#btn-home').isHidden(),key+' no navigation on Home');
   await page.locator('[data-open-view="marea"]').click();await page.locator('.app-view[data-view="marea"]').waitFor();await page.locator('#btn-home').click();await page.locator('#dashboard').waitFor();check(await page.locator('#btn-home').isHidden(),key+' direct Home action');
   await page.locator('[data-open-view="orari"]').click();await page.locator('.app-view[data-view="orari"]').waitFor();await page.locator('#btn-back').click();await page.locator('#dashboard').waitFor();check(await page.locator('#btn-back').isHidden(),key+' back action');
   await photograph(page,version,key,'home');await geometry(page,'#dashboard [role=tab]',true,key,'Home');
   if(!await page.locator('#btn-profile').isVisible())await page.locator('#nav-more summary').click();await tap(page,page.locator('#btn-profile'),true,key+' profile');await page.locator('#modal-profile').waitFor();await photograph(page,version,key,'profilo');await page.locator('.modal-close-prof').click();
   if(!await page.locator('#nav-more').evaluate(e=>e.open))await page.locator('#nav-more summary').click();
   await page.locator('#nav-more-actions button[aria-label="Privacy e consensi"]').click();
   const privacy=page.getByRole('dialog',{name:'Privacy e consensi',exact:true});await privacy.waitFor();await photograph(page,version,key,'privacy');await page.keyboard.press('Escape');await privacy.waitFor({state:'hidden'});
   if(!await page.locator('#nav-more').evaluate(e=>e.open))await page.locator('#nav-more summary').click();await page.locator('#btn-admin').click();await page.locator('#admin-users .admin-user').first().waitFor();await page.locator('#ui-loading').waitFor({state:'hidden'});const adminMetrics=await geometry(page,'#admin-tabs button',true,key,'Amministrazione');if(width===390&&zoom===100)check(adminMetrics.controls.every(c=>Math.abs(c.height-53.5)<=3),key+' administration tab height',adminMetrics);await photograph(page,version,key,'admin');
  }
  if(!strict){await visit(page,url,null,zoom,matricola);if(!await page.locator('#btn-profile').isVisible())await page.locator('#nav-more summary').click();await page.locator('#btn-profile').click();await page.locator('#modal-profile').waitFor();await photograph(page,version,key,'profilo');await page.locator('.modal-close-prof').click();if(!await page.locator('#nav-more').evaluate(e=>e.open))await page.locator('#nav-more summary').click();await page.locator('#btn-admin').click();await page.locator('#admin-users .admin-user').first().waitFor();await page.locator('#ui-loading').waitFor({state:'hidden'});await geometry(page,'#admin-tabs button',false,key,'Amministrazione');await photograph(page,version,key,'admin');}
  await page.keyboard.press('Escape');await visit(page,url,null,zoom,matricola);
  if(!await page.locator('#btn-notifications').isVisible()&&!await page.locator('#nav-more').evaluate(e=>e.open))await page.locator('#nav-more summary').click();
  await page.locator('#btn-notifications').click();await page.locator('#modal-notifications').waitFor();await photograph(page,version,key,'notifiche');await page.locator('#notification-close').click();
  console.log('DESIGN_MATRIX '+version+' '+key);
 }catch(error){failures.push({label:version+' '+key+' scenario',message:error.message});console.error('DESIGN_SCENARIO '+version+' '+key+' '+error.message);await photograph(page,version,key,'errore').catch(()=>{});}
 finally{await context.close();}
}
try{
 if(before)for(const [width,theme,zoom] of [[320,'light',100],[390,'light',100],[390,'dark',200]])await run('prima',before,width,theme,zoom);
 for(const width of widths)for(const theme of themes)for(const zoom of sizes)await run('dopo',after,width,theme,zoom);
 // The side-by-side file is composed exclusively from real viewport captures.
 const context=await browser.newContext({viewport:{width:800,height:920},deviceScaleFactor:1}),page=await context.newPage();
 try{
  for(const [key,filename] of captures){
   if(!key.startsWith('prima/'))continue;const suffix=key.slice(6),other=captures.get('dopo/'+suffix);if(!other)continue;
   const images=await Promise.all([filename,other].map(name=>readFile(path.join(output,name)).then(b=>b.toString('base64'))));
   const width=Number(suffix.split('-')[0]);await page.setViewportSize({width:width*2+32,height:900});
   await page.setContent('<style>body{margin:8px;font:16px system-ui;background:#e9eef4;color:#0b1520}main{display:flex;gap:16px}figure{margin:0}img{display:block;width:'+width+'px;height:844px}figcaption{font-weight:700;margin-bottom:8px}</style><main>'+images.map((src,i)=>'<figure><figcaption>'+(i?'Dopo':'Prima')+'</figcaption><img src="data:image/png;base64,'+src+'"></figure>').join('')+'</main>');
   await page.screenshot({path:path.join(output,'affiancato-'+suffix.replaceAll('/','-')+'.png'),fullPage:false});
  }
 }finally{await context.close();}
}finally{
 await writeFile(path.join(output,'results.json'),JSON.stringify({results,failures,screenshots:[...captures.values()],limitations:['Synthetic isolated environment','200% root text-size emulation, not OS font scaling','No deploy or production data']},null,2));
 await browser.close();
}
console.log('DESIGN_AUDIT_RESULT '+JSON.stringify({checks:results.length,failures}));
assert.equal(failures.length,0,'Design audit failures: '+JSON.stringify(failures));
