// Real browser against the disposable review fixture. Never use a production URL.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {PNG} from './document-store-fixture.mjs';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135';
assert.equal(new URL(base).hostname,'127.0.0.1');
const output='work/guide-browser';await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.REVIEW_BROWSER_CHANNEL||'chrome'});
const sessions=new Map(),contexts=[],results=[];
async function setup(account,width=390,theme='light',zoom=100){
 const c=await browser.newContext({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,colorScheme:theme,serviceWorkers:'block',storageState:sessions.get(account)});
 contexts.push(c);await c.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
 // Only pre-existing reading reminders are suppressed in this suite; the
 // navigation audit runs the real first-access and consent sequence.
 await c.route('**/api/auth/reminders',r=>r.fulfill({json:{access:{hidden:true},discussion:{hidden:true}}}));
 if(account&&!sessions.has(account)){
  assert.equal((await c.request.post(base+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}})).status(),200);
  sessions.set(account,await c.storageState());
 }
 const p=await c.newPage();p.setDefaultTimeout(20000);
 await p.goto(base+(account?'/':'/login.html'));
 if(account)await p.waitForFunction(a=>document.getElementById('prof-mat')?.textContent===a,account);
 await p.evaluate(({theme,zoom})=>{document.documentElement.dataset.theme=theme;document.documentElement.style.fontSize=zoom+'%';},{theme,zoom});
 return {c,p};
}
const shot=(p,name)=>p.screenshot({path:output+'/'+name+'.png',fullPage:false});
const guide=p=>p.locator('#usage-guide');
const entry=(p,id)=>guide(p).locator('[data-guide-entry="'+id+'"]');
const chapter=(p,id)=>guide(p).locator('[data-guide-group="'+id+'"]');
async function open(p,guest=false){
 if(guest)await p.locator('#login-guide').click();else{
  if(!await p.locator('#btn-guide').isVisible())await p.locator('#nav-more summary').click();
  await p.locator('#btn-guide').click();
 }
 await guide(p).waitFor({state:'visible'});
 assert.equal(await p.locator('#usage-guide[open]').count(),1);
 assert.equal(await p.locator('.guide-overlay').count(),0);
}
async function find(p,query,id){await p.locator('#guide-search').fill(query);await entry(p,id).click();await p.locator('#guide-heading').waitFor();for(const title of ['A cosa serve?','Dove lo trovo?','Cosa devo fare?','Cosa succede dopo?'])assert.ok(await guide(p).getByRole('heading',{name:title,exact:true}).isVisible());}
async function close(p){await p.keyboard.press('Escape');await guide(p).waitFor({state:'hidden'});}
async function geometry(p,label){
 const g=await guide(p).evaluate(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,client:n.clientWidth,scroll:n.scrollWidth,overflow:[...n.querySelectorAll('*')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>r.right+1).map(e=>({tag:e.tagName,id:e.id,width:e.getBoundingClientRect().width,txt:e.textContent.slice(0,60)})).slice(0,8)};});
 assert.ok(g.left>=-1&&g.right<=g.width+1&&g.top>=-1&&g.bottom<=g.height+1,label+' dialog outside viewport '+JSON.stringify(g));
 assert.ok(g.scroll<=g.client+2,label+' guide horizontal overflow '+JSON.stringify(g));
 results.push({label,geometry:g,passed:true});
}
async function bell(p){if(!await p.locator('#btn-notifications').isVisible())await p.locator('#nav-more summary').click();await p.locator('#btn-notifications').click();await p.locator('[data-notification-filter="documents"]').waitFor();}
try{
 const {c:guest,p:login}=await setup(null,320,'light',200);
 await open(login,true);await find(login,'password','accesso-recover');assert.equal(await chapter(login,'admin').count(),0);await geometry(login,'guest-320-200');await shot(login,'01-accesso');await close(login);assert.ok(await login.locator('#form-login').isVisible());await guest.close();
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){
  const {c,p}=await setup('DEMO2',width,theme,zoom);const label=width+'-'+theme+'-'+zoom;
  await open(p);await geometry(p,label+'-indice');
  assert.equal(await chapter(p,'admin').count(),0);
  assert.ok(await chapter(p,'cambi').isVisible());
  if(width===390&&zoom===100)await shot(p,'02-indice-'+theme);
  await find(p,'inserire un turno','calendario-add');await geometry(p,label+'-operazione');
  assert.match(await guide(p).innerText(),/Salva turno/);
  if(width===320&&zoom===200)await shot(p,'03-turno-'+theme+'-200');
  await close(p);assert.ok(await p.locator('#dashboard').isVisible());await c.close();
 }
 for(const [account,swaps,discussion,admin] of [['DEMO2',true,false,false],['DEMO3',true,true,false],['DEMO4',false,true,false],['DEMO',true,true,true]]){
  const {c,p}=await setup(account);await open(p);
  assert.equal(await chapter(p,'cambi').count(),Number(swaps));assert.equal(await chapter(p,'admin').count(),Number(admin));
  await p.locator('#guide-search').fill('discussione');assert.equal(await entry(p,'flotta-discussion').count(),Number(discussion));
  await p.locator('#guide-search').fill('barca');assert.ok(await entry(p,'flotta-boat').count());assert.equal(await entry(p,'orari-change').count(),Number(admin));
  if(swaps){await find(p,'cambio due date','cambi-multi');assert.match(await guide(p).innerText(),/Aggiungi un altro turno/);assert.match(await guide(p).innerText(),/non aggiorna ancora i calendari/);
   await find(p,'email','cambi-email');assert.match(await guide(p).innerText(),/Ho inviato l’email e confermo il cambio/);assert.match(await guide(p).innerText(),/Non è prova di consegna/);if(account==='DEMO3')await shot(p,'04-cambio-email');}
  if(admin){await find(p,'cambiare barca','orari-change');assert.match(await guide(p).innerText(),/Da una partenza/);await shot(p,'05-cambio-barca');}
  await close(p);results.push({label:'ruolo-'+account,passed:true});await c.close();
 }
 const {c:member,p}=await setup('DEMO2');
 const writes=[];p.on('request',r=>{if(r.method()!=='GET'&&/\/api\/(shifts|shift-swaps|machine-boats|documents|privacy)(?:\/|$)/.test(new URL(r.url()).pathname))writes.push(r.method()+' '+new URL(r.url()).pathname);});
 await p.locator('#home-documenti').click();await p.locator('#documents-search').waitFor();await p.locator('#ui-loading').waitFor({state:'hidden'});
 const current=p.url();await p.locator('#guide-context').click();await guide(p).waitFor({state:'visible'});
 assert.equal(await p.locator('#guide-heading').textContent(),'Documenti utili');
 await entry(p,'documenti-search').click();await guide(p).getByRole('button',{name:'Mostrami come fare'}).click();
 const tour=p.locator('#guide-tour-panel');await tour.waitFor();assert.ok(await p.locator('#documents-search.guide-spotlight').count());
 await tour.getByRole('button',{name:'Avanti',exact:true}).click();assert.ok(await p.locator('#documents-filter-trigger.guide-spotlight').count());
 // Simulate missing control locally, not missing data via a production API.
 await p.locator('#documents-filter-trigger').evaluate(n=>n.hidden=true);
 await tour.getByText('Comando non disponibile in questa schermata.',{exact:false}).waitFor();assert.equal(await p.locator('.guide-spotlight').count(),0);
 await p.locator('#documents-filter-trigger').evaluate(n=>n.hidden=false);
 await tour.getByRole('button',{name:'Indietro',exact:true}).click();await shot(p,'06-tour-documenti');
 await tour.getByRole('button',{name:'Chiudi',exact:true}).click();await tour.waitFor({state:'detached'});
 assert.equal(await p.locator('.guide-spotlight').count(),0);assert.equal(p.url(),current);assert.deepEqual(writes,[]);
 await p.locator('#guide-context').click();await guide(p).waitFor();await close(p);assert.equal(await p.locator('#guide-context').evaluate(n=>n===document.activeElement),true);
 results.push({label:'tour-context-no-write',passed:true});
 // Real publication and notification opening, with a second authorized account.
 const {c:administrator,p:adminPage}=await setup('DEMO');const admin=(await (await administrator.request.get(base+'/api/auth/me')).json());
 const listing=await (await administrator.request.get(base+'/api/documents?gestione=1')).json();
 const create=await administrator.request.post(base+'/api/documents',{headers:{'Content-Type':'application/octet-stream','X-Documents-Account':String(admin.id),'X-Documents-Revision':String(listing.revision),'X-Documents-Metadata':Buffer.from(JSON.stringify({title:'Documento guida dimostrativo',visible:false})).toString('base64')},data:PNG});
 assert.equal(create.status(),201);
 const after=await (await administrator.request.get(base+'/api/documents?gestione=1')).json(),doc=after.items.find(x=>x.title==='Documento guida dimostrativo');
 const items=async c=>(await (await c.request.get(base+'/api/notifications')).json()).items.filter(x=>x.category==='documents');
 assert.ok(!(await items(member)).some(x=>x.target.id===doc.id));
 const published=await administrator.request.patch(base+'/api/documents/'+doc.id,{headers:{'X-Documents-Account':String(admin.id),'X-Documents-Revision':String(after.revision)},data:{visible:true}});assert.equal(published.status(),200);
 const n=(await items(member)).find(x=>x.target.id===doc.id);assert.ok(n&&!n.read);
 await p.bringToFront();await p.reload();await p.locator('#documents-search').waitFor();await p.locator('#ui-loading').waitFor({state:'hidden'});
 await bell(p);await p.locator('[data-notification-filter="documents"]').click();
 const notification=p.locator('[data-notification-key="'+n.key+'"]');await notification.waitFor();await shot(p,'07-notifica-documento');await notification.click();
 await p.locator('#modal-notifications').waitFor({state:'hidden'});
 const row=p.locator('.document-row[data-document-id="'+doc.id+'"]');await row.waitFor();await p.locator('#ui-loading').waitFor({state:'hidden'});
 await p.waitForFunction(id=>document.activeElement?.closest('.document-row')?.dataset.documentId===id,doc.id);
 assert.ok((await items(member)).find(x=>x.key===n.key).read);assert.equal((await items(administrator)).find(x=>x.key===n.key).read,false);
 await shot(p,'08-documento-dalla-notifica');results.push({label:'notifica-documenti',passed:true});
 console.log('GUIDE_BROWSER_OK '+JSON.stringify({results:results.length,roles:4,viewportMatrices:12,notification:true,noWrites:true}));
}finally{await writeFile(output+'/results.json',JSON.stringify(results,null,2));await Promise.all(contexts.map(c=>c.close().catch(()=>{})));await browser.close();}
