import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135',before=process.env.REVIEW_BASELINE_URL,date='2026-11-24';
for(const url of [base,before].filter(Boolean))assert.equal(new URL(url).hostname,'127.0.0.1');
const output=path.resolve('work/machine-boat-browser');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'}),checks=[],files=[],sessions=new Map();
async function shot(page,name){const file=name+'.png';await page.screenshot({path:path.join(output,file),fullPage:false});files.push(file);}
async function session(url,width,theme,zoom,account='DEMO'){
 const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,colorScheme:theme,isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
 const key=url+'|'+account;
 if(sessions.has(key))await context.addCookies(sessions.get(key));
 else {assert.equal((await context.request.post(url+'/api/auth/login',{data:{matricola:account,password:'DemoPassword!8'}})).status(),200);sessions.set(key,await context.cookies());}
 const user=await (await context.request.get(url+'/api/auth/me')).json();
 assert.equal((await context.request.put(url+'/api/preferences/theme',{data:{account_id:user.id,theme}})).status(),200);
 const page=await context.newPage();page.setDefaultTimeout(15000);
 await page.goto(url+'/');await page.waitForFunction(a=>document.getElementById('prof-mat')?.textContent===a,account);
 await page.locator('#ui-loading').waitFor({state:'hidden'});await page.evaluate(z=>document.documentElement.style.fontSize=z+'%',zoom);
 return {context,page};
}
async function assignments(page){
 await page.locator('[data-open-view="orari"]').click();await page.locator('#ui-loading').waitFor({state:'hidden'});await page.locator('#schedule-tab-assignments').click();
 await page.locator('#schedule-assignments-panel').waitFor({state:'visible'});
 await page.locator('#machine-service-date').fill('24/11/2026');await page.locator('#machine-service-date').dispatchEvent('change');
 await page.locator('#machine-assignments-list .machine-assignment-row').first().waitFor();
}
try{
 if(before){
  const {context,page}=await session(before,390,'light',100);
  try{
   await page.locator('[data-open-view="flotta"]').click();await page.locator('#fleet-vessel').waitFor();await shot(page,'prima-flotta');
   await page.locator('#btn-back').click();await page.locator('#dashboard').waitFor();
   await assignments(page);await shot(page,'prima-assegnazioni');await page.locator('#machine-assignments-form').scrollIntoViewIfNeeded();await shot(page,'prima-modulo-generico');
  }finally{await context.close();}
 }
 let changed=false;
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){
  const key=width+'-'+theme+'-'+zoom,{context,page}=await session(base,width,theme,zoom,'BOATQA');
  try{
   await page.locator('[data-open-view="flotta"]').click();await page.locator('#fleet-vessel').waitFor();
   assert.equal(await page.locator('#vessel-query').isVisible(),true);await shot(page,'dopo-'+key+'-flotta');
   await page.locator('#btn-back').click();await page.locator('#dashboard').waitFor();
   await assignments(page);await shot(page,'dopo-'+key+'-assegnazioni');
   const data=await (await context.request.get(base+'/api/machine-boats?date='+date)).json(),p=data.plans.find(p=>p.hasAssignments&&!p.ambiguous);
   assert.ok(p);const button=page.locator('button[data-machine-plan="'+p.machine+'"]');await button.scrollIntoViewIfNeeded();await button.click();
   const dialog=page.locator('#machine-editor-dialog');await dialog.waitFor();await dialog.locator('#machine-boat option').nth(1).waitFor({state:'attached'});
   assert.equal(await dialog.locator('#machine-anchor-kind').inputValue(),'departure');
   assert.equal(await page.locator('dialog[open]').count(),1);
   const overflow=await dialog.evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth,window:document.documentElement.scrollWidth,viewport:innerWidth}));
   assert.ok(overflow.scroll<=overflow.client+1&&overflow.window<=overflow.viewport+1,JSON.stringify(overflow));
   await shot(page,'dopo-'+key+'-finestra');
   if(!changed&&width===390&&theme==='light'&&zoom===100){
    const plan=await (await context.request.get(base+'/api/machine-boats/'+p.machine+'/plan?date='+date)).json();
    const departure=plan.options.find(o=>o.kind==='departure'&&o.second>plan.from),other=data.boats.find(b=>b.id!==plan.bands[0].boat_id);assert.ok(departure&&other);
    await dialog.locator('#machine-anchor').selectOption(JSON.stringify({kind:'departure',trip_id:departure.trip_id,stop_sequence:departure.stop_sequence}));
    await dialog.locator('#machine-boat').selectOption(String(other.id));await dialog.locator('#machine-editor-submit').click();
    await dialog.locator('#machine-editor-preview').waitFor();await shot(page,'dopo-anteprima-cambio');
    await dialog.locator('#machine-editor-confirm').click();await dialog.waitFor({state:'hidden'});
    const after=await (await context.request.get(base+'/api/machine-boats/'+p.machine+'/plan?date='+date)).json();
    assert.equal(after.bands.find(b=>b.from===departure.second).boat_id,other.id);assert.equal(after.bands[0].boat_id,plan.bands[0].boat_id);
    changed=true;
   }else{await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});}
   assert.ok(await button.evaluate(e=>e===document.activeElement));
   checks.push(key);
  }finally{await context.close();}
 }
 assert.ok(changed);
 const {context,page}=await session(base,390,'light',100,'BOATREAD');
 try{
  await assignments(page);assert.equal(await page.locator('#machine-copy-previous').isHidden(),true);
  await page.locator('button[data-machine-plan]').first().click();await page.locator('#machine-editor-dialog').waitFor();
  await page.locator('#machine-editor-bands p').first().waitFor();assert.equal(await page.locator('#machine-assignments-form').isHidden(),true);
 }finally{await context.close();}
 console.log('MACHINE_BOAT_BROWSER_OK '+JSON.stringify(checks));
}finally{await writeFile(path.join(output,'results.json'),JSON.stringify({checks,files},null,2));await browser.close();}
