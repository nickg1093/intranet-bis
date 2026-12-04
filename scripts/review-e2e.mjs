import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
// Optional development tooling: never a production dependency.
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base=process.env.REVIEW_BASE_URL || 'http://127.0.0.1:3135';
const baseline=process.env.REVIEW_BASELINE_URL;
for(const url of [base,baseline].filter(Boolean))assert.equal(new URL(url).hostname,'127.0.0.1','Use only the disposable loopback fixture');
const output=path.resolve(process.env.REVIEW_OUTPUT || 'work/review-e2e');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.REVIEW_BROWSER_CHANNEL || 'msedge'});
const results=[],screenshots=[],errors=[];
const wait=page=>page.waitForTimeout(180);
const ordinanceFixture={records:[{source:'laguna',number:'77/2026',description:'Canale San Cristoforo - dati di collaudo',relevance:'area di possibile interesse',url:'https://www.autoritalaguna.it/wp-content/uploads/determine-manager-allegati/ordinanza-20261106-134503-1FJMVH.pdf'}],sources:[{id:'laguna',name:'Autorità per la Laguna',status:'indice acquisito',url:'https://www.autoritalaguna.it/ordinanze/'}],lastSuccess:Date.UTC(2026,11,4),partial:true};
async function mockOrdinances(context){await context.route('**/api/ordinances',route=>route.fulfill({status:200,json:ordinanceFixture}));}
async function login(page,url,account='DEMO'){
  await page.goto(url+'/login.html');await page.locator('#login-matricola').fill(account);await page.locator('#login-password').fill('DemoPassword!8');
  await page.getByRole('button',{name:'Accedi',exact:true}).click();await page.waitForURL(url+'/');
  await page.waitForFunction(()=>document.getElementById('home-tide').textContent==='90');await wait(page);
}
async function audit(page,label,strict=true){
  const data=await page.evaluate(()=>{
    const visible=node=>node.getClientRects().length>0;
    const unnamed=[...document.querySelectorAll('button,input:not([type="hidden"]),select,textarea,[role="button"],summary')].filter(node=>visible(node)&&!node.disabled)
      .filter(node=>!node.getAttribute('aria-label')&&!node.getAttribute('aria-labelledby')&&!node.title&&!node.textContent.trim()&&!(node.labels?.length))
      .map(node=>node.id||node.className);
    const style=getComputedStyle(document.body),dark=document.documentElement.dataset.theme==='dark';
    const home=[...document.querySelectorAll('.home-panel')].find(visible),primary=[...document.querySelectorAll('.btn-primary')].find(visible);
    return {viewport:innerWidth,width:document.documentElement.scrollWidth,unnamed,font:style.fontFamily,
      bodyBackground:style.backgroundColor,expectedBackground:dark?'rgb(10, 16, 25)':'rgb(233, 238, 244)',
      homeBackground:home?getComputedStyle(home).backgroundColor:null,expectedSurface:dark?'rgb(18, 26, 40)':'rgb(255, 255, 255)',
      primaryBackground:primary?getComputedStyle(primary).backgroundColor:null,expectedAccent:dark?'rgb(108, 178, 255)':'rgb(11, 98, 196)'};
  });
  results.push({label,...data});
  if(strict){assert.match(data.font,/system-ui|sans-serif/,label+' application font');assert.equal(data.bodyBackground,data.expectedBackground,label+' body background');if(data.homeBackground)assert.equal(data.homeBackground,data.expectedSurface,label+' panel background');if(data.primaryBackground)assert.equal(data.primaryBackground,data.expectedAccent,label+' primary button background');assert.ok(data.width<=data.viewport+1,label+' horizontal overflow '+data.width);assert.deepEqual(data.unnamed,[],label+' unnamed controls');}
}
async function shot(page,version,view,width,theme){
  const file=`${version}-${view}-${width}-${theme}.png`;await page.screenshot({path:path.join(output,file),fullPage:true});
  screenshots.push({version,view,width,theme,file});await audit(page,file,version==='dopo');
}
async function home(page){if(await page.locator('#btn-back').isVisible())await page.locator('#btn-back').click();await wait(page);}
async function open(page,view){await home(page);await page.locator(`[data-open-view="${view}"]`).click();await wait(page);}
try{
  for(const [version,url]of (process.env.REVIEW_FUNCTIONAL_ONLY?[]:[...(baseline?[['prima',baseline]]:[]),['dopo',base]])){
    for(const width of [320,360,390,430,1280])for(const theme of ['light','dark']){
      const context=await browser.newContext({viewport:{width,height:width===1280?900:844},deviceScaleFactor:1,colorScheme:theme,isMobile:width<500,hasTouch:width<500});
      await context.route('https://tile.openstreetmap.org/**',route=>route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')}));
      await context.addInitScript(theme=>localStorage.setItem('intranet.theme',theme),theme);
      const page=await context.newPage();page.on('pageerror',error=>errors.push({version,width,theme,message:error.message}));
      await page.goto(url+'/login.html');await shot(page,version,'login',width,theme);
      await login(page,url);await shot(page,version,'home',width,theme);
      await open(page,'marea');
      const transitTrigger=page.getByRole('button',{name:'Verifica transiti',exact:true});
      const transitDialog=await transitTrigger.isVisible();
      if(transitDialog)await transitTrigger.click();
      await page.locator('#tide-vessel-query').fill('ALILAGUNA 2');await page.locator('#tide-vessel-suggestions button').first().click();
      if(transitDialog){await shot(page,version,'verifica-transiti',width,theme);await page.getByRole('button',{name:'Chiudi transiti',exact:true}).click();}
      await shot(page,version,'marea',width,theme);
      if(version==='dopo'){await mockOrdinances(context);await open(page,'ordinanze');await page.waitForSelector('#ordinances-list article');await shot(page,version,'ordinanze',width,theme);}
      await open(page,'visibilita');await shot(page,version,'meteo',width,theme);
      await page.locator('#meteo-tab-vento').click();await shot(page,version,'vento',width,theme);
      await open(page,'flotta');await page.locator('#vessel-query').fill('ALILAGUNA 2');await page.locator('#vessel-suggestions button').first().click();await wait(page);
      await shot(page,version,'flotta',width,theme);
      await open(page,'orari');await page.waitForSelector('.schedule-alert-item');await shot(page,version,'transiti90',width,theme);
      await page.locator('#schedule-tab-map').click();await page.waitForSelector('.leaflet-container');await wait(page);await shot(page,version,'mappa',width,theme);
      await page.locator('#schedule-tab-list').click();await wait(page);await shot(page,version,'orari',width,theme);
      await open(page,'turni');await shot(page,version,'calendario',width,theme);
      await page.locator('[data-shift-pane="summary"]').click();await wait(page);await shot(page,version,'riepilogo',width,theme);
      await page.locator('#shift-add').click();await page.locator('#shift-kind').selectOption('vacation');await shot(page,version,'inserimento',width,theme);
      await context.close();console.log(`Visual ${version} ${width} ${theme}: OK`);
    }
  }
  await writeFile(path.join(output,'visual-results.json'),JSON.stringify({results,errors,screenshots},null,2));
  assert.deepEqual(errors,[],'JavaScript errors in browser');
  // The following actions exercise real frontend + Express + temporary SQLite.
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
  page.on('pageerror',error=>errors.push({message:error.message}));await login(page,base);
  const json=async(route,method='GET',body)=>{
    const response=await context.request.fetch(base+route,{method,data:body});assert.ok(response.ok(),route+' '+response.status());return response.json();
  };
  await page.locator('#home-customize').click();
  await page.getByRole('button',{name:'Sposta giù Marea',exact:true}).click();
  assert.equal(await page.locator('.home-order-list li').first().getAttribute('data-panel-id'),'visibilita');
  await page.getByRole('button',{name:'Salva ordine',exact:true}).click();await page.waitForSelector('.home-order-dialog',{state:'detached'});
  assert.equal((await json('/api/preferences')).home_order[0],'visibilita');
  // A second browser context represents a second device signed into the account.
  const device=await browser.newContext({viewport:{width:1280,height:900}}),other=await device.newPage();await login(other,base);
  await other.waitForFunction(()=>document.querySelector('#dashboard>.home-panel').dataset.panelId==='visibilita');
  const positions=await other.locator('#dashboard>.home-panel').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y};}));
  assert.ok(positions.every((p,i)=>!i||p.y>=positions[i-1].y&& (p.y!==positions[i-1].y||p.x>positions[i-1].x)),'visual order equals DOM order');
  await device.close();await page.bringToFront();
  await page.locator('#home-customize').click();await page.getByRole('button',{name:'Ordine predefinito',exact:true}).click();
  await page.getByRole('button',{name:'Annulla',exact:true}).click();assert.equal(await page.locator('#dashboard>.home-panel').first().getAttribute('data-panel-id'),'visibilita');
  await page.locator('#home-customize').click();
  await page.locator('.home-order-list li[data-panel-id="tpl"]').dragTo(page.locator('.home-order-list li').first());
  assert.equal(await page.locator('.home-order-list li').first().getAttribute('data-panel-id'),'tpl');
  await page.getByRole('button',{name:'Ordine predefinito',exact:true}).click();await page.getByRole('button',{name:'Salva ordine',exact:true}).click();
  await page.waitForSelector('.home-order-dialog',{state:'detached'});console.log('Home personalization: OK');results.push({label:'Home: drag, accessible moves, cancel, reset and cross-device persistence',pass:true});
  await mockOrdinances(context);
  await open(page,'ordinanze');await page.waitForSelector('#ordinances-list article');
  await page.locator('#ordinances-query').fill('nessuna corrispondenza');assert.equal(await page.locator('#ordinances-list article').count(),0);
  await page.locator('#ordinances-query').fill('Cristoforo');assert.equal(await page.locator('#ordinances-list article').count(),1);
  await page.locator('#ordinances-source').selectOption('comune');assert.equal(await page.locator('#ordinances-list article').count(),0);
  await page.locator('#ordinances-source').selectOption('all');assert.equal(await page.locator('#ordinances-list article').count(),1);
  await context.unroute('**/api/ordinances');await context.route('**/api/ordinances',route=>route.fulfill({status:503,json:{error:'fixture unavailable'}}));
  await page.locator('#ordinances-refresh').click();await page.waitForFunction(()=>document.getElementById('ordinances-status').textContent.includes('Risultati precedenti conservati'));
  assert.equal(await page.locator('#ordinances-list article').count(),1);
  await context.unroute('**/api/ordinances');await mockOrdinances(context);
  await home(page);assert.equal(await page.locator('[data-view="ordinanze"]').isVisible(),false);
  results.push({label:'Ordinanze: search, source filter, failure cache and return to dashboard',pass:true});
  await open(page,'turni');await page.locator('.shift-chip').filter({hasText:'LAA1'}).click();await page.getByRole('button',{name:'Modifica turno',exact:true}).click();
  const existingColor=await page.locator('#shift-color').inputValue();assert.equal(existingColor,'#285fc1');
  await page.locator('#shift-kind').selectOption('vacation');assert.equal(await page.locator('#shift-follow-catalog').isChecked(),false);assert.equal(await page.locator('#shift-follow-catalog').isDisabled(),true);
  await page.locator('#shift-note').fill('Nota E2E conservata');await page.locator('#shift-color-palette [data-custom-trigger]').click();
  assert.equal(await page.locator('.standard-color').count(),60);await page.locator('#shift-custom-hex').fill('#1A3675');await page.getByRole('button',{name:'Applica colore',exact:true}).click();
  await page.getByRole('button',{name:'Salva turno',exact:true}).click();await page.locator('#shift-review-confirm').click();await page.waitForSelector('#shift-review-modal',{state:'hidden'});
  let data=await json('/api/shifts?from=2026-11-24&to=2026-11-24');let item=data.items[0];assert.equal(item.kind,'vacation');assert.equal(item.paid_minutes,0);assert.equal(item.note,'Nota E2E conservata');assert.equal(item.color,'#1a3675');
  await page.locator('.shift-chip').filter({hasText:'Ferie'}).last().click();
  await page.getByRole('button',{name:'Modifica turno',exact:true}).click();await page.locator('#shift-kind').selectOption('rest');await page.locator('#shift-cancel').click();
  assert.equal((await json('/api/shifts?from=2026-11-24&to=2026-11-24')).items[0].kind,'vacation');
  await page.locator('#shift-add').click();await page.locator('#shift-kind').selectOption('vacation');assert.equal(await page.locator('#shift-color').inputValue(),'#1a3675');
  await page.locator('#shift-kind').selectOption('work');await page.locator('#shift-code').fill('QA LIBERO');await page.locator('#shift-start').fill('22:30');await page.locator('#shift-end').fill('05:30');await page.locator('#shift-paid').fill('6:30');
  await page.locator('#shift-note').fill('Bozza che deve restare');
  assert.equal(await page.locator('#shift-note').inputValue(),'Bozza che deve restare');
  await page.locator('#shift-note').focus();
  const beforeLive=await page.evaluate(()=>({focus:document.activeElement.id,scroll:scrollY}));
  await json('/__qa/scenario','PUT',{level:110});await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>document.getElementById('home-tide').textContent==='110');
  assert.equal(await page.locator('#shift-note').inputValue(),'Bozza che deve restare');assert.equal(await page.evaluate(()=>document.activeElement.id),beforeLive.focus);
  assert.ok(Math.abs((await page.evaluate(()=>scrollY))-beforeLive.scroll)<=1,'silent update preserves scroll');
  await page.getByRole('button',{name:'Salva turno',exact:true}).click();await page.locator('#shift-review-confirm').click();await page.waitForSelector('#shift-review-modal',{state:'hidden'});
  data=await json('/api/shifts?from=2026-11-24&to=2026-11-24');item=data.items.find(row=>row.code==='QA LIBERO');assert.equal(item.paid_minutes,390);assert.equal(item.end_time,'05:30');
  await page.locator('.shift-chip').filter({hasText:'QA LIBERO'}).click();await page.getByRole('button',{name:'Elimina turno',exact:true}).click();await page.getByRole('button',{name:'Conferma eliminazione',exact:true}).click();
  await page.waitForFunction(()=>document.getElementById('shift-delete-confirm')===null);assert.equal((await json('/api/shifts?from=2026-11-24&to=2026-11-24')).items.some(row=>row.id===item.id),false);
  console.log('Calendar CRUD and live inputs: OK');results.push({label:'Calendar: causal change, cancellation, saved color, manual overnight shift, deletion and live form preservation',pass:true});
  // Source states through actual production transit computation in the fixture.
  await home(page);
  for(const [level,available,label]of [[90,true,'criticità90'],[85,true,'soglia85'],[60,true,'regolare60'],[60,false,'indisponibile']]){
    await json('/__qa/scenario','PUT',{level,available});await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.evaluate(async()=>{const {refreshTransitAlerts}=await import('/js/machine-assignments-ui.js');await refreshTransitAlerts(true);});
    const alerts=await json('/api/machine-boats/alerts');
    if(!available)assert.ok(alerts.unknown>0);else if(level===90)assert.ok(alerts.items.some(item=>item.action==='frazionamento_arrivo'));else if(level===60)assert.equal(alerts.blocked,0);
    await page.screenshot({path:path.join(output,'scenario-'+label+'.png'),fullPage:true});
  }
  await json('/__qa/scenario','PUT',{level:90,available:true});
  await open(page,'orari');await page.evaluate(async()=>{const {refreshTransitAlerts}=await import('/js/machine-assignments-ui.js');await refreshTransitAlerts(true);});
  await page.locator('button.schedule-alert-item[data-trip]').first().click();await page.waitForSelector('#schedule-map-panel:not([hidden])');await page.waitForSelector('.schedule-rail:not([hidden])');
  results.push({label:'Critical trip opens the simulated map and stop rail',pass:true});
  // Reflow with enlarged text, including overlays, without shrinking controls.
  await page.reload();await wait(page);await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  for(const view of ['marea','visibilita','flotta','orari','turni','ordinanze']){await open(page,view);await audit(page,'200% '+view);await page.screenshot({path:path.join(output,'testo200-'+view+'.png'),fullPage:true});}
  await page.evaluate(()=>document.documentElement.style.fontSize='');await home(page);await page.locator('#home-customize').click();
  await page.locator('.home-order-dialog button').first().focus();await page.keyboard.press('Shift+Tab');assert.equal(await page.locator('.home-order-dialog').evaluate(node=>node.contains(document.activeElement)),true);
  await page.keyboard.press('Escape');assert.equal(await page.locator('.home-order-dialog').count(),0);
  results.push({label:'Source scenarios, enlarged text 200% and keyboard focus trap',pass:true});
  await context.close();
  const isolated=await browser.newContext(),sailor=await isolated.newPage();await login(sailor,base,'DEMO2');
  assert.equal((await (await isolated.request.get(base+'/api/preferences')).json()).colors.length,0);
  assert.equal((await isolated.request.get(base+'/api/chat/messages?boat_id=1')).status(),403);await isolated.close();
  assert.deepEqual(errors,[]);results.push({label:'Account isolation and sailor exclusion from discussion',pass:true});
  await writeFile(path.join(output,'risultati.json'),JSON.stringify({results,errors,screenshots},null,2));
  await writeFile(path.join(output,'confronto.html'),`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ALI Utility · confronto verificato</title><style>body{font:16px/1.5 system-ui;margin:24px;background:#edf2f7;color:#10243a}header{max-width:1000px;margin:auto}form{display:flex;flex-wrap:wrap;gap:12px}label{display:grid}select{padding:10px}main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start;margin:20px auto;max-width:1400px}figure{margin:0;min-width:0}img{width:100%;height:auto;border:1px solid #98a6b7}figcaption{font-weight:700} @media(max-width:650px){main{grid-template-columns:1fr}}</style><header><h1>ALI Utility · prima / dopo</h1><p>Dati simulati, database temporanei separati. Desktop e viewport mobili emulati; non sostituiscono prove fisiche Android/iOS.</p><form><label>Vista<select id="view">${[...new Set(screenshots.map(x=>x.view))].map(x=>'<option>'+x+'</option>').join('')}</select></label><label>Larghezza<select id="width">${[320,360,390,430,1280].map(x=>'<option>'+x+'</option>').join('')}</select></label><label>Tema<select id="theme"><option>light</option><option>dark</option></select></label></form></header><main>${['prima','dopo'].map(x=>'<figure><figcaption>'+x.toUpperCase()+'</figcaption><img id="'+x+'" alt="'+x+'"></figure>').join('')}</main><script>const update=()=>{for(const version of ['prima','dopo'])document.getElementById(version).src=version+'-'+document.getElementById('view').value+'-'+document.getElementById('width').value+'-'+document.getElementById('theme').value+'.png';};document.querySelector('form').addEventListener('change',update);update();</script></html>`);
  console.log('E2E completed:',results.length,'checks,',screenshots.length,'screenshots, zero JS errors');
}finally{await browser.close();}
