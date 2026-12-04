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
   await page.locator('#ordinances-zone').selectOption('San Marco');assert.equal(await page.locator('#ordinances-list article').count(),1);
   status=503;await page.locator('#ordinances-refresh').click();await page.waitForFunction(()=>document.querySelector('#ordinances-status').textContent.includes('Risultati precedenti conservati'));
   await page.locator('#ordinances-reset').click();assert.match(await page.locator('#ordinances-status').innerText(),/Risultati precedenti conservati/);
   status=403;await page.locator('#ordinances-refresh').click();await page.waitForFunction(()=>document.querySelector('#ordinances-status').textContent.includes('Privacy'));
   assert.equal(await page.locator('#ordinances-list article').count(),0);
   status=200;await page.locator('#ordinances-refresh').click();await page.locator('#ordinances-list article').first().waitFor();
   await page.locator('#ordinances-theme').click();for(const id of await page.locator('svg use').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href').split('#').at(-1))))assert.ok(sprite.includes('id="'+id+'"'),'Missing SVG '+id);
   await page.evaluate(()=>document.documentElement.style.fontSize='200%');await audit('zoom');
   assert.deepEqual(errors,[]);
  }finally{await context.close()}
 }
 console.log('Ordinanze: 4 viewport/tema, ricerca, filtri, paginazione, errori, privacy e zoom superati.');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true})}
