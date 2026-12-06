import {pickChoice} from './browser-choice.mjs';
// Real browser test with a disposable DB and deterministic, explicitly simulated notices.
import assert from 'node:assert/strict';
import {mkdir,rm,mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import bcrypt from 'bcryptjs';
import {chromium} from 'playwright';
const dir=await mkdtemp(path.join(tmpdir(),'ordinances-browser-'));
process.env.DB_PATH=path.join(dir,'test.db');process.env.NODE_ENV='test';process.env.GITHUB_TOKEN='';process.env.GITHUB_DATA_REPO='';
const {default:db}=await import('../src/config/database.js');
const {default:app}=await import('../src/app.js');
db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,group_name) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,'captain','Test')").run('ORDBROWSER','Utente','Test','ordinances-browser@example.invalid',bcrypt.hashSync('Password!8',4));
const server=createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,channel:'chrome'});
const output=path.resolve('work/ordinances-browser');await mkdir(output,{recursive:true});
const day=Date.parse('2026-12-04T10:00:00Z');
const sprite=await readFile('public/icons/sprite.svg','utf8');
const fixture={records:[
 {id:'a',source:'laguna',number:'77/2026',description:'Canale San Cristoforo - esempio di collaudo',url:'https://www.autoritalaguna.it/wp-content/uploads/a.pdf',relevance:'area di possibile interesse',analysis:{zones:['San Cristoforo'],periods:[{start:'2026-11-06',end:'2027-01-31'}],evidence:[{page:1,text:'Velocità minima durante i lavori.'}]}},
 {id:'b',source:'comune',number:'452/2026',description:'Lavori a San Marco',url:'https://www.comune.venezia.it/ordinanze',relevance:'riferimento alla linea',declaredStart:'05/12/2026',declaredEnd:'06/12/2026',analysis:{zones:['San Marco']}},
 ...Array.from({length:25},(_,i)=>({id:'c'+i,source:'laguna',number:(100+i)+'/2026',description:'Esempio archivio '+i,url:'https://www.autoritalaguna.it/wp-content/uploads/a.pdf',relevance:'area di possibile interesse',archived:true}))
],sources:[{id:'laguna',name:'Autorità per la Laguna',url:'https://www.autoritalaguna.it/ordinanze/',status:'indice acquisito'}],lastSuccess:day,partial:true};
try{
 for(const [width,theme] of [[320,'light'],[390,'dark'],[430,'light'],[1280,'dark']]){
  const context=await browser.newContext({viewport:{width,height:844},colorScheme:theme,isMobile:width<500,hasTouch:width<500});
  try{
   await context.addInitScript(({day,theme})=>{const Native=Date;globalThis.Date=class extends Native{constructor(...a){super(...(a.length?a:[day]))}static now(){return day}};localStorage.setItem('intranet.theme',theme)},{day,theme});
   const response=await context.request.post(base+'/api/auth/login',{data:{matricola:'ORDBROWSER',password:'Password!8'}});assert.equal(response.status(),200);
   const account=await (await context.request.get(base+'/api/auth/me')).json();
   assert.equal((await context.request.put(base+'/api/preferences/theme',{data:{account_id:account.id,theme}})).status(),200);
   let status=200;
   await context.route(url=>url.pathname==='/api/ordinances',route=>route.fulfill({status,json:status===200?fixture:{error:'fixture'}}));
   const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/ordinanze');await page.locator('#ordinances-list article').first().waitFor();
   const shield=page.locator('.ordinances-beta svg');assert.equal(await shield.locator('use').getAttribute('href'),'/icons/sprite.svg#i-shield');assert.ok(await shield.isVisible());const shieldRect=await shield.boundingBox();assert.ok(shieldRect.width>=15&&shieldRect.height>=15);
   const audit=async label=>{const w=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(w.scroll<=w.w+1,label+' horizontal overflow '+JSON.stringify(w));await page.screenshot({path:path.join(output,width+'-'+theme+'-'+label+'.png'),fullPage:true})};
   assert.equal(await page.locator('#ordinances-list article').count(),20);
   await audit('initial');
   await page.locator('#ordinances-more').click();assert.equal(await page.locator('#ordinances-list article').count(),27);
   await page.locator('[data-period="today"]').click();assert.equal(await page.locator('#ordinances-list article').count(),1);
   await page.locator('details.ordinances-evidence summary').click();assert.equal(await page.locator('details.ordinances-evidence').evaluate(e=>e.open),true);
   await page.locator('#ordinances-query').fill('minima velocita');assert.equal(await page.locator('#ordinances-list article').count(),1);
   await audit('filtered');
   await page.locator('#ordinances-reset').click();
   assert.equal(await page.locator('#ordinances-filters').isVisible(),false);await page.locator('#ordinances-filter-toggle').click();assert.equal(await page.locator('#ordinances-filters').isVisible(),true);
   await pickChoice(page,'ordinances-zone','San Marco');assert.equal(await page.locator('#ordinances-list article').count(),1);
   status=503;await page.locator('#ordinances-refresh').click();await page.waitForFunction(()=>document.querySelector('#ordinances-status').textContent.includes('Risultati precedenti conservati'));
   await page.locator('#ordinances-reset').click();assert.match(await page.locator('#ordinances-status').innerText(),/Risultati precedenti conservati/);
   status=403;await page.locator('#ordinances-refresh').click();await page.waitForFunction(()=>document.querySelector('#ordinances-status').textContent.includes('Privacy'));
   assert.equal(await page.locator('#ordinances-list article').count(),0);
   status=200;await page.locator('#ordinances-refresh').click();await page.locator('#ordinances-list article').first().waitFor();
   await page.locator('#ordinances-theme').click();const expected=theme==='dark'?'light':'dark';await page.waitForFunction(value=>document.documentElement.dataset.accountTheme===value,expected);
   const second=await browser.newContext({colorScheme:theme});try{
    assert.equal((await second.request.post(base+'/api/auth/login',{data:{matricola:'ORDBROWSER',password:'Password!8'}})).status(),200);
    assert.equal((await (await second.request.get(base+'/api/auth/me')).json()).theme,expected);
   }finally{await second.close();}
   for(const id of await page.locator('svg use').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href').split('#').at(-1))))assert.ok(sprite.includes('id="'+id+'"'),'Missing SVG '+id);
   await page.evaluate(()=>document.documentElement.style.fontSize='200%');await audit('zoom');
   assert.deepEqual(errors,[]);
   if(width===390){
    // Separate mocked v2 session: prove server pagination, query races, and
    // snapshot conflict without touching live data or remote providers.
    await context.unrouteAll({behavior:'wait'});
    const seen=[],snapshot='a'.repeat(64),nextSnapshot='b'.repeat(64);
    let version=snapshot,conflict=false,delay=false;
    const records=Array.from({length:27},(_,i)=>({id:'v2:'+i,source:'comune',number:String(1000+i),published:'04/12/2026',description:'Ordinanza simulata '+i,url:'https://www.comune.venezia.it/ordinanze',textStatus:'testo indicizzato',indexedPageCount:2,ocrPageCount:1,analysis:{zones:['San Marco']},matches:[]}));
    await context.route(url=>url.pathname==='/api/ordinances',async route=>{
     const p=new URL(route.request().url()).searchParams;
     const q=p.get('query')||'',offset=Number(p.get('offset')||0),period=p.get('period')||'all';
     seen.push({q,offset,period,snapshot:p.get('snapshot')});
     if(delay&&q==='ACTV')await new Promise(r=>setTimeout(r,700));
     if(offset&&conflict){conflict=false;version=nextSnapshot;return route.fulfill({status:409,json:{error:'snapshot cambiato'}})}
     const matches=q?records.filter((_,i)=>q==='Alilaguna'?i===2:q==='ACTV'?i===1:false):records;
     const counts={all:matches.length,today:0,future:0,past:0,unknown:matches.length};
     const filtered=period==='all'||period==='unknown'?matches:[];
     return route.fulfill({status:200,json:{mode:'partitioned',snapshotId:version,day:'2026-12-04',currentCount:27,total:filtered.length,offset,limit:20,counts,coverage:{total:27,indexed:27,partial:0},zones:['San Marco'],sources:fixture.sources,lastSuccess:day,records:filtered.slice(offset,offset+20).map(r=>({...r,matches:q?[{page:2,method:'ocr',text:'Citazione '+q}]:[]}))}});
    });
    await page.reload();await page.waitForFunction(()=>document.querySelectorAll('#ordinances-list article').length===20);
    assert.match(await page.locator('#ordinances-count').innerText(),/27 risultati.*20 mostrati/);
    await page.locator('#ordinances-more').click();await page.waitForFunction(()=>document.querySelectorAll('#ordinances-list article').length===27);
    assert.equal(seen.at(-1).snapshot,snapshot);assert.equal(seen.at(-1).offset,20);
    await page.locator('#ordinances-refresh').click();await page.waitForFunction(()=>document.querySelectorAll('#ordinances-list article').length===20);
    conflict=true;await page.locator('#ordinances-more').click();
    await page.waitForFunction(()=>!document.querySelector('#ordinances-list').hasAttribute('aria-busy'));
    assert.equal(await page.locator('#ordinances-list article').count(),20);assert.equal(seen.at(-1).offset,0);
    delay=true;await page.locator('#ordinances-query').fill('ACTV');
    await page.waitForTimeout(450);await page.locator('#ordinances-query').fill('Alilaguna');
    await page.waitForFunction(()=>document.querySelector('#ordinances-list')?.textContent.includes('Citazione Alilaguna'));
    assert.equal(await page.locator('#ordinances-list article').count(),1);
    assert.doesNotMatch(await page.locator('#ordinances-list').innerText(),/Citazione ACTV/);
    assert.match(await page.locator('#ordinances-list').innerText(),/OCR su 1 pagine/);
    assert.deepEqual(errors,[]);
   }
  }finally{await context.close()}
 }
 console.log('Ordinanze: 4 viewport/tema, ricerca, filtri, paginazione, errori, privacy e zoom superati.');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true})}
