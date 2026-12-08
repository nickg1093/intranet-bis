import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {summerZip} from '../tests/fixtures/seasonal-feed.js';
const base='http://127.0.0.1:3137',out='work/seasonal/recovery-browser',officialZip=Buffer.from(summerZip());
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'}),contexts=[],checks=[];
async function setup(width,theme,zoom,account){
 const c=await browser.newContext({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,colorScheme:theme,serviceWorkers:'block'});contexts.push(c);
 await c.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await c.route('**/api/auth/reminders',r=>r.fulfill({json:{access:{hidden:true},discussion:{hidden:true}}}));
 assert.equal((await c.request.post(base+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}})).status(),200);
 const p=await c.newPage();p.setDefaultTimeout(20000);
 await p.goto(base+'/');await p.waitForFunction(a=>document.getElementById('prof-mat')?.textContent===a,account);
 await p.evaluate(({theme,zoom})=>{document.documentElement.dataset.theme=theme;document.documentElement.style.fontSize=zoom+'%';},{theme,zoom});
 return {c,p};
}
async function panel(p){
 if(!await p.locator('#btn-admin').isVisible())await p.locator('#nav-more summary').click();
 await p.locator('#btn-admin').click();await p.locator('#modal-admin').waitFor();
 await p.locator('#ui-loading').waitFor({state:'hidden'});
 if(!await p.locator('.admin-service-tools').evaluate(n=>n.open))await p.locator('.admin-service-tools > summary').click();
 await p.locator('#admin-seasonal-tools > summary').click();
 await p.waitForFunction(()=>!document.getElementById('admin-seasonal-pick').disabled);
}
async function geometry(p,selector,label){
 const el=p.locator(selector);await el.waitFor();await el.scrollIntoViewIfNeeded();
 const g=await el.evaluate(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,viewport:innerWidth,client:n.clientWidth,scroll:n.scrollWidth,doc:document.documentElement.scrollWidth,overflow:[...n.querySelectorAll('*')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>r.right+2).map(e=>({id:e.id,tag:e.tagName,cls:String(e.className),right:e.getBoundingClientRect().right})).slice(0,12)};});
 assert.ok(g.left>=-1&&g.right<=g.viewport+1&&g.scroll<=g.client+2&&g.doc<=g.viewport+2,label+' '+JSON.stringify(g));
 await p.screenshot({path:out+'/'+label+'.png'});checks.push({label,geometry:g});
}
try{
 const {c,p}=await setup(390,'dark',100,'DEMO');await panel(p);
 const state=async()=>await (await c.request.get(base+'/__qa/gtfs-recovery/state')).json();
 const initial=await state();
 await geometry(p,'#admin-seasonal-tools','390-dark-initial');
 await p.locator('#admin-seasonal-file').setInputFiles({name:'invalid.zip',mimeType:'application/zip',buffer:Buffer.from('bad')});
 await p.locator('#admin-seasonal-preview').click();
 await p.locator('#admin-seasonal-summary').filter({hasText:'non valido'}).waitFor();
 assert.equal((await state()).publishes,0);assert.equal(await p.locator('#admin-seasonal-import').isVisible(),false);
 await p.locator('#admin-seasonal-file').setInputFiles({name:'alilaguna-ufficiale-esempio.zip',mimeType:'application/zip',buffer:officialZip});
 const response=p.waitForResponse(r=>r.url().endsWith('/seasonal-recovery/preview')&&r.request().method()==='POST');
 await p.locator('#admin-seasonal-preview').click();
 const preview=await (await response).json();assert.equal(preview.allowed,true);assert.equal(preview.summary.trips,6);
 await p.locator('#admin-seasonal-import').waitFor();await geometry(p,'#admin-seasonal-tools','390-dark-preview');
 assert.deepEqual(await state(),initial);
 const member=await setup(390,'light',100,'DEMO2');
 assert.equal((await member.c.request.get(base+'/api/admin/seasonal-recovery')).status(),403);
 assert.equal((await member.c.request.post(base+'/api/admin/seasonal-recovery/import',{data:{id:preview.id,confirmed:true}})).status(),403);
 const other=await setup(1280,'light',100,'QA01');
 assert.equal((await other.c.request.post(base+'/api/admin/seasonal-recovery/import',{data:{id:preview.id,confirmed:true}})).status(),409);
 await p.bringToFront();await p.locator('#admin-seasonal-import').click();
 await p.locator('.ui-confirm').getByRole('button',{name:'Annulla',exact:true}).click();assert.equal((await state()).publishes,0);
 await p.locator('#admin-seasonal-import').click();await p.locator('.ui-confirm').getByRole('button',{name:'Importa GTFS',exact:true}).waitFor();await p.screenshot({path:out+'/390-dark-confirm.png'});
 await p.locator('.ui-confirm').getByRole('button',{name:'Importa GTFS',exact:true}).click();
 await p.locator('#admin-seasonal-summary').filter({hasText:'Aggiornamento acquisito'}).waitFor();
 assert.equal((await state()).publishes,1);assert.equal((await c.request.post(base+'/api/admin/seasonal-recovery/import',{data:{id:preview.id,confirmed:true}})).status(),409);
 await geometry(p,'#admin-seasonal-tools','390-dark-imported');
 await other.p.bringToFront();await panel(other.p);await geometry(other.p,'#admin-seasonal-tools','1280-light-initial');
 await other.p.locator('#admin-seasonal-file').setInputFiles({name:'alilaguna.zip',mimeType:'application/zip',buffer:officialZip});
 const duplicateResponse=other.p.waitForResponse(r=>r.url().endsWith('/seasonal-recovery/preview')&&r.request().method()==='POST');await other.p.locator('#admin-seasonal-preview').click();const duplicate=await (await duplicateResponse).json();assert.equal(duplicate.summary?.hash,preview.summary.hash,JSON.stringify(duplicate));assert.equal(duplicate.summary.changed,false,JSON.stringify(duplicate));await other.p.locator('#admin-seasonal-summary').filter({hasText:'Dati già presenti'}).waitFor();
 await geometry(other.p,'#admin-seasonal-tools','1280-light-deduplicated');await other.p.locator('#admin-seasonal-cancel').click();
 await other.p.setViewportSize({width:320,height:844});await other.p.evaluate(()=>document.documentElement.style.fontSize='200%');
 await geometry(other.p,'#admin-seasonal-tools','320-light-200-panel');
 const buttons=await other.p.locator('#admin-seasonal-tools .btn > span').evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length).map(n=>{const r=n.closest('button,summary').getBoundingClientRect(),range=document.createRange();range.selectNodeContents(n);return {label:n.textContent,inside:[...range.getClientRects()].every(t=>t.left>=r.left+2&&t.right<=r.right-2)};}));
 assert.ok(buttons.length>=3&&buttons.every(x=>x.inside),JSON.stringify(buttons));
 await other.p.locator('#admin-seasonal-check').click();await other.p.locator('.ui-confirm').getByRole('button',{name:'Verifica aggiornamenti',exact:true}).click();
 await other.p.locator('#admin-seasonal-status').filter({hasText:'Dati invariati'}).waitFor();
 assert.equal((await state()).publishes,1);
 console.log('GTFS_RECOVERY_BROWSER_OK '+checks.length+' screenshots/geometry + manual import, access, duplicate and direct recovery.');
}finally{await writeFile(out+'/results.json',JSON.stringify(checks,null,2));await Promise.all(contexts.map(c=>c.close().catch(()=>{})));await browser.close();}
