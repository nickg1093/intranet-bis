import {pickChoice} from './browser-choice.mjs';
// Real browser regression for account color suggestions, disposable loopback fixture only.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135';
assert.equal(new URL(base).hostname,'127.0.0.1');
const output='work/shift-color-browser';await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.REVIEW_BROWSER_CHANNEL||'chrome'});
const results=[],contexts=[];
// review-fixture.mjs fixes the browser clock to 24 November 2026.
// Seed an unused day in that same visible month, not the runner's wall clock.
const date='2026-11-20';
async function session(account){
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});contexts.push(context);
 await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(base).origin?route.continue():route.abort());
 assert.equal((await context.request.post(base+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}})).status(),200);
 const page=await context.newPage();page.setDefaultTimeout(15000);
 return {context,page,account};
}
async function seed(context,kind,code,color,shift_date=date){
 const response=await context.request.post(base+'/api/shifts',{data:{shift_date,kind,code,color,start_time:'06:00',end_time:'12:30',paid_minutes:390,extras_auto:false,extras:{},follow_catalog:false}});
 assert.equal(response.status(),201,await response.text());
}
async function editor(s){
 await s.page.goto(base+'/');
 await s.page.waitForFunction(account=>document.getElementById('prof-mat')?.textContent===account,s.account);
 await s.page.locator('[data-open-view="turni"]').click();
 await s.page.locator('#shift-add').waitFor();
 await s.page.locator('#ui-loading').waitFor({state:'hidden'});
 await s.page.locator('#shift-add').click();await s.page.locator('#shift-pane-editor').waitFor();
}
async function expected(page,color,label){
 await page.waitForFunction(color=>document.getElementById('shift-color')?.value===color&&[...document.querySelectorAll('#shift-color-palette [data-color]')].some(n=>n.dataset.color===color&&n.getAttribute('aria-pressed')==='true'),color);
 results.push(label);
}
async function holdPreferences(s){
 let release;const gate=new Promise(resolve=>{release=resolve;});
 const handler=async route=>{await gate;await route.continue();};
 await s.context.route(u=>u.pathname==='/api/preferences',handler);
 return async()=>{const response=s.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/preferences'&&r.status()===200);release();await response;await s.context.unroute(u=>u.pathname==='/api/preferences',handler);};
}
try{
 const s=await session('QA16'),p=s.page;
 await seed(s.context,'work','LAA1','rose');
 const old=(await (await s.context.request.get(base+'/api/shifts?from='+date+'&to='+date)).json()).items.find(x=>x.code==='LAA1'&&x.color==='rose');
 assert.ok(old);
 await seed(s.context,'work','LAA1','green','2026-11-27');
 await seed(s.context,'work','LBA1','#123456','2026-11-27');
 for(const [kind,color] of [['rest','amber'],['comp_rest','slate'],['vacation','violet'],['absence','#345678'],['missed_rest','rose']])await seed(s.context,kind,'',color,'2026-11-28');
 // More than six preference colors: the older selected one must still be visible.
 const release=await holdPreferences(s);await editor(s);
 await p.locator('#shift-code').fill(' laa1 ');await expected(p,'blue','default while preferences are pending');
 await release();await expected(p,'green','late preferences automatically applied to normalized code');
 await p.locator('#shift-code').fill('LBA1');await expected(p,'#123456','different code custom color');
 // Catalog selection (using a known valid service date) follows the same rule.
 await p.locator('#shift-date').evaluate(n=>{n.value='24/11/2026';n.dispatchEvent(new Event('change',{bubbles:true}));});
 await p.locator('#shift-code').fill('LAA1');
 await p.locator('#shift-code-options button').filter({hasText:/^LAA1 ·/}).first().click();await expected(p,'green','catalog selection');
 for(const [kind,color] of [['rest','amber'],['comp_rest','slate'],['vacation','violet'],['absence','#345678'],['missed_rest','rose']]){
  await pickChoice(p,'shift-kind',kind);await expected(p,color,'causale '+kind);
 }
 await p.locator('#shift-cancel').click();await p.locator('#shift-add').waitFor();
 await p.locator('[data-shift-item="'+old.id+'"]').click();await p.locator('#shift-preview-edit').click();
 await expected(p,'rose','existing shift retains its stored color rather than the preference');
 await p.locator('#shift-cancel').click();
 // Another device has the same account preferences, including delayed delivery.
 const second=await session('QA16');const releaseSecond=await holdPreferences(second);
 await editor(second);await second.page.locator('#shift-code').fill('LAA1');
 await second.page.locator('#shift-color-palette [data-color="amber"]').click();
 await releaseSecond();await expected(second.page,'amber','manual choice survives late preferences');
 await second.page.locator('#shift-code').fill('LBA1');await expected(second.page,'#123456','new key uses its own preference');
 await pickChoice(second.page,'shift-kind','rest');await expected(second.page,'amber','same account on second device');
 await second.page.locator('#shift-color-palette [data-color="green"]').click();
 await second.page.locator('#shift-date').evaluate(n=>{n.value='26/11/2026';n.dispatchEvent(new Event('change',{bubbles:true}));});
 await second.page.locator('#shift-form button[type=submit]').click();
 await second.page.locator('#shift-review-modal').waitFor();await second.page.locator('#shift-interval').fill('2');
 await second.page.locator('#shift-forever').check();await second.page.locator('#shift-review-confirm').click();
 await second.page.locator('#shift-pane-calendar').waitFor();await second.page.locator('#ui-loading').waitFor({state:'hidden'});
 const saved=(await (await second.context.request.get(base+'/api/shifts?from=2026-11-26&to=2026-11-30')).json()).items.filter(x=>x.kind==='rest'&&x.series_id);
 assert.equal(saved.length,3);assert.ok(saved.every(x=>x.color==='green'));results.push('recurrence stores selected color in every occurrence');
 await second.page.locator('#shift-add').click();await pickChoice(second.page,'shift-kind','rest');await expected(second.page,'green','new preference immediately after saving');
 await second.page.screenshot({path:output+'/automatic-rest.png',fullPage:false});
 const separate=await session('QA15');await editor(separate);await separate.page.locator('#shift-code').fill('LAA1');await expected(separate.page,'blue','separate account has no inherited color');
 const existing=(await (await s.context.request.get(base+'/api/shifts?from='+date+'&to='+date)).json()).items.find(x=>x.id===old.id);
 assert.equal(existing.color,'rose');results.push('original stored color unchanged');
 console.log('SHIFT_COLOR_BROWSER_OK '+JSON.stringify(results));
}finally{await writeFile(output+'/results.json',JSON.stringify(results,null,2));await Promise.all(contexts.map(c=>c.close()));await browser.close();}
