import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';import {chromium} from 'playwright';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135',out='work/crew-privacy-browser',key='notice:crew-calendar-privacy-2026-12-05';
assert.equal(new URL(base).hostname,'127.0.0.1');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});const errors=[],checks=[];
async function login(context){
 const r=await context.request.post(base+'/api/auth/login',{data:{matricola:'DEMO2',password:'DemoPassword!8'}});assert.equal(r.status(),200);
}
async function context(){const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,colorScheme:'dark',serviceWorkers:'block'});await c.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());await login(c);return c;}
async function visit(c){const p=await c.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));await p.goto(base+'/');await p.waitForFunction(()=>document.getElementById('prof-mat')?.textContent==='DEMO2');await p.locator('#ui-loading').waitFor({state:'hidden'});return p;}
const row=p=>p.locator('#notification-items button[data-notification-key="'+key+'"]');
async function bell(p){const b=p.locator('#btn-notifications');if(!await b.isVisible())await p.locator('#nav-more summary').click();await b.click();await row(p).waitFor();assert.equal(await row(p).count(),1);}
async function snap(c){return (await c.request.get(base+'/api/notifications')).json();}
async function privacy(p){const win=p.locator('#crew-privacy-dialog');await win.waitFor();await win.locator('#crew-privacy-content strong').first().waitFor();assert.match(await win.innerText(),/5 dicembre 2026/);assert.match(await win.innerText(),/non ufficiale/);assert.equal(await win.locator('input').count(),0);assert.equal(await p.locator('dialog[open]').count(),1);return win;}
try{
 const a=await context(),p=await visit(a);
 const home=p.locator('#home-notification-notice');await home.waitFor();assert.match(await home.innerText(),/Equipaggio da calendario/);assert.match(await home.innerText(),/5 dicembre 2026/);assert.equal(await p.locator('dialog[open]').count(),0);
 await p.screenshot({path:out+'/01-home.png',fullPage:false});const first=await snap(a);assert.equal(first.items.filter(i=>i.key===key).length,1);assert.equal(first.items.find(i=>i.key===key).home_shown,true);assert.equal(first.items.find(i=>i.key===key).read,false);checks.push('Home first and unread');
 const b=await context(),q=await visit(b);await bell(q);assert.ok(await q.locator('#home-notification-notice').isHidden());assert.match(await row(q).innerText(),/Leggi l’informativa/);assert.equal(await row(q).getAttribute('data-unread'),'true');await q.screenshot({path:out+'/02-campanella.png',fullPage:false});await q.locator('#notification-close').click();checks.push('second device: one bell item, no repeated Home');
 await p.locator('#home-notification-open').click();const win=await privacy(p);await p.screenshot({path:out+'/03-informativa.png',fullPage:false});await p.keyboard.press('Escape');await win.waitFor({state:'hidden'});assert.ok(await home.isHidden());await p.waitForFunction(async key=>(await (await fetch('/api/notifications')).json()).items.find(i=>i.key===key)?.read===true,key);
 await q.reload();await q.waitForFunction(()=>document.getElementById('prof-mat')?.textContent==='DEMO2');await bell(q);assert.equal(await row(q).getAttribute('data-unread'),'false');await row(q).click();await privacy(q);await q.goBack();await q.locator('#crew-privacy-dialog').waitFor({state:'hidden'});checks.push('Home action, synced read, bell action, Back');
 await a.request.post(base+'/api/auth/logout');await login(a);await p.reload();await p.waitForFunction(()=>document.getElementById('prof-mat')?.textContent==='DEMO2');await bell(p);assert.ok(await home.isHidden());assert.equal(await row(p).count(),1);await p.locator('#notification-close').click();checks.push('logout/login');
 await p.locator('[data-open-view="turni"]').first().click();await p.locator('#shift-calendar').waitFor();await p.locator('[data-view="turni"] [data-detail-dialog="crew-privacy-dialog"]').click();await privacy(p);await p.keyboard.press('Escape');await p.locator('#crew-privacy-dialog').waitFor({state:'hidden'});await p.locator('#btn-home').click();
 await p.locator('[data-open-view="orari"]').first().click();await p.locator('[data-view="orari"] [data-detail-dialog="crew-privacy-dialog"]').click();await privacy(p);await p.keyboard.press('Escape');await p.locator('#crew-privacy-dialog').waitFor({state:'hidden'});checks.push('Calendar and operational entry points');
 if(!await p.locator('#nav-more').evaluate(e=>e.open))await p.locator('#nav-more summary').click();await p.locator('#nav-more-actions button[aria-label="Privacy e consensi"]').click();const central=p.getByRole('dialog',{name:'Privacy e consensi',exact:true});await central.waitFor();await central.locator('[data-privacy-information="crew-calendar"]').click();await privacy(p);await p.keyboard.press('Escape');await p.locator('#crew-privacy-dialog').waitFor({state:'hidden'});checks.push('Central Privacy informational row');
 const state=await (await a.request.get(base+'/api/privacy')).json();assert.equal(state.state.calendar.choice,'accept');assert.equal(state.state.operational.choice,'accept');assert.ok(!Object.hasOwn(state.policies,'crew-calendar'));
 await a.close();await b.close();assert.deepEqual(errors,[]);
}finally{await writeFile(out+'/results.json',JSON.stringify({checks,errors},null,2));await browser.close();}
console.log('CREW_PRIVACY_BROWSER_OK '+JSON.stringify(checks));
