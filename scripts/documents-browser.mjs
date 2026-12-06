import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {PNG,makePdf} from './document-store-fixture.mjs';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135';assert.equal(new URL(base).hostname,'127.0.0.1');
const output='work/documents-browser';await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.REVIEW_BROWSER_CHANNEL||'chrome'});
const results=[],contexts=[],sessions=new Map();
async function ctx(width,theme,account){const c=await browser.newContext({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,colorScheme:theme,serviceWorkers:'block',storageState:account?sessions.get(account):undefined});contexts.push(c);await c.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());await c.route('**/api/auth/reminders',r=>r.fulfill({json:{access:{hidden:true},discussion:{hidden:true}}}));return c;}
const shot=(p,name)=>p.screenshot({path:output+'/'+name+'.png',fullPage:true});
async function scale(p,theme,zoom){await p.evaluate(({theme,zoom})=>{document.documentElement.dataset.theme=theme;document.documentElement.style.fontSize=zoom+'%';},{theme,zoom});await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));}
async function login(c,matricola){if(!sessions.has(matricola)){const r=await c.request.post(base+'/api/auth/login',{data:{matricola,password:'DemoPassword!8'}});assert.equal(r.status(),200);sessions.set(matricola,await c.storageState());}}
async function layout(p,label){const g=await p.evaluate(()=>{const card=document.querySelector('.auth-card'),footer=document.querySelector('.legal-footer'),form=[...document.querySelectorAll('.auth-form')].find(n=>n.getClientRects().length),r=n=>{const x=n.getBoundingClientRect();return {left:x.left,right:x.right,top:x.top+scrollY,bottom:x.bottom+scrollY}};return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,card:card&&r(card),footer:footer&&r(footer),form:form&&r(form)};});assert.ok(g.scrollWidth<=g.width+1,label+' horizontal overflow '+JSON.stringify(g));if(g.card){assert.ok(g.card.left>=-1&&g.card.right<=g.width+1);assert.ok(g.footer.top>=g.card.bottom-1,label+' footer overlap');assert.ok(g.form.bottom<=g.card.bottom+1,label+' form clipped');}results.push({label,...g});}
async function documentHeader(page){
 const topBar=page.locator('.top-nav');assert.equal(await topBar.count(),1);
 assert.equal(await topBar.locator('.app-brand-icon').getAttribute('src'),'/icons/app-icon.svg?v=3');
 await page.locator('#btn-notifications').waitFor({state:'attached'});
 const more=page.locator('#nav-more');if(!await more.evaluate(e=>e.open))await more.locator('summary').click();
 for(const id of ['btn-back','btn-home','btn-theme','btn-profile','btn-logout']){
  const control=topBar.locator('#'+id),box=await control.boundingBox();
  assert.ok(box&&box.width>=43&&box.height>=43&&box.x>=-1&&box.x+box.width<=page.viewportSize().width+1,id+' outside responsive header');
 }
 assert.equal(await topBar.locator('#btn-notifications').count(),1);
 await more.locator('summary').press('Escape');
}
const collection=p=>p.locator('[data-view="documenti"]');
const consult=p=>p.goto(base+'/documenti');
const waitRow=(p,title)=>collection(p).locator('.document-row h2').filter({hasText:title}).waitFor();
const finishLoading=p=>p.locator('#ui-loading').waitFor({state:'hidden'});
const pdfTitle='PDF dimostrativo',imageTitle='Immagine dimostrativa',badTitle='PDF non visualizzabile';
let pdfId;
try{
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){
  const label=width+'-'+theme+'-'+zoom,c=await ctx(width,theme),p=await c.newPage();await p.goto(base+'/login.html');await scale(p,theme,zoom);
  await layout(p,label+'-login');await shot(p,label+'-login');await p.locator('#show-register').click();await p.locator('#form-register').waitFor();
  await layout(p,label+'-register');await p.locator('#show-login').scrollIntoViewIfNeeded();assert.ok(await p.locator('#show-login').isVisible());await shot(p,label+'-register');await c.close();
 }
 // Actual login return and the same authenticated shell as Home.
 const a=await ctx(390,'dark'),p=await a.newPage();await p.goto(base+'/login.html');await p.locator('#login-documents').click();await p.waitForURL(/login\.html\?returnTo=/);
 await p.locator('#login-matricola').fill('DEMO');await p.locator('#login-password').fill('DemoPassword!8');await p.locator('#form-login [type=submit]').click();
 await p.waitForURL(base+'/?view=documenti');await p.locator('#documents-manage').waitFor();await finishLoading(p);sessions.set('DEMO',await a.storageState());
 await p.evaluate(()=>{window.__documentNav=document.querySelector('.top-nav');});
 await p.locator('#btn-home').click();await p.locator('#home-documenti').waitFor();await shot(p,'390-home');
 await p.locator('#home-documenti').click();await p.locator('#documents-manage').waitFor();await finishLoading(p);
 assert.equal(await p.evaluate(()=>window.__documentNav===document.querySelector('.top-nav')),true);
 await p.locator('#documents-manage').click();await p.locator('#documents-editor').waitFor();await finishLoading(p);
 async function add(title,file){await p.locator('#document-title').fill(title);await p.locator('#document-file').setInputFiles(file);await p.locator('#document-save').click();await waitRow(p,title);await finishLoading(p);}
 const pdfBytes=makePdf(3*1024*1024,2);
 assert.ok(pdfBytes.length>2.9*1024*1024);
 await add(pdfTitle,{name:'documento.pdf',mimeType:'application/pdf',buffer:pdfBytes});
 await add(imageTitle,{name:'immagine.png',mimeType:'image/png',buffer:PNG});
 await add(badTitle,{name:'non-valido.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\ninvalid document\n%%EOF\n')});
 await p.locator('#documents-filter-trigger').click();await p.locator('#documents-filter-choices').waitFor();await shot(p,'390-filtri');await p.keyboard.press('Escape');await p.locator('#documents-filter-choices').waitFor({state:'hidden'});assert.equal(await p.locator('#documents-filter-trigger').evaluate(n=>n===document.activeElement),true);
 await p.getByRole('button',{name:'Sposta su '+imageTitle}).click();await p.waitForFunction(()=>document.querySelector('.document-row h2')?.textContent==='Immagine dimostrativa');await finishLoading(p);
 const image=p.locator('.document-row').filter({has:p.getByRole('heading',{name:imageTitle,exact:true})});
 await image.getByRole('button',{name:'Modifica',exact:true}).click();await p.locator('#document-visible').uncheck();await p.locator('#document-save').click();await image.getByText('Nascosto',{exact:false}).waitFor();await finishLoading(p);
 await shot(p,'390-gestione');
 const m=await ctx(390,'light');await login(m,'DEMO2');const q=await m.newPage();await consult(q);await waitRow(q,pdfTitle);assert.equal(await q.getByRole('heading',{name:imageTitle,exact:true}).count(),0);assert.equal(await q.locator('#documents-manage').isVisible(),false);
 await p.bringToFront();await image.getByRole('button',{name:'Modifica',exact:true}).click();await p.locator('#document-visible').check();await p.locator('#document-save').click();await image.getByText('Nascosto',{exact:false}).waitFor({state:'hidden'});await finishLoading(p);
 await q.bringToFront();await q.reload();await waitRow(q,imageTitle);await finishLoading(q);
 const pdfRow=q.locator('.document-row').filter({has:q.getByRole('heading',{name:pdfTitle,exact:true})});pdfId=await pdfRow.getAttribute('data-document-id');
 await pdfRow.scrollIntoViewIfNeeded();await pdfRow.locator('[data-thumb-state="ready"]').waitFor({timeout:45000});
 const openPdf=q.getByRole('button',{name:'Apri file PDF: '+pdfTitle});
 assert.equal(await openPdf.locator('use').getAttribute('href'),'/icons/sprite.svg#i-file-pdf');
 const originalUrl=q.url();await openPdf.click();await q.locator('#document-preview[open]').waitFor();await q.locator('#document-preview-canvas canvas').waitFor({timeout:45000});await finishLoading(q);
 assert.equal(q.url(),originalUrl);assert.equal(m.pages().length,1);assert.equal(await q.locator('#document-page-number').textContent(),'Pagina 1 di 2');
 await q.locator('#document-page-next').click();await q.getByText('Pagina 2 di 2',{exact:true}).waitFor();await finishLoading(q);await shot(q,'390-pdf-interno');
 const [download]=await Promise.all([q.waitForEvent('download'),q.getByRole('link',{name:'Scarica PDF'}).click()]);
 assert.equal(download.suggestedFilename(),'documento.pdf');
 await q.goBack();await q.locator('#document-preview').waitFor({state:'hidden'});assert.equal(q.url(),originalUrl);assert.equal(await openPdf.evaluate(n=>n===document.activeElement),true);
 const openImage=q.getByRole('button',{name:'Apri file immagine: '+imageTitle});
 assert.equal(await openImage.locator('use').getAttribute('href'),'/icons/sprite.svg#i-file-image');
 await q.locator('#documents-search').fill('Immagine');assert.equal(await collection(q).locator('.document-row').count(),1);
 const thumb=q.getByRole('button',{name:'Anteprima: '+imageTitle});await thumb.locator('canvas').waitFor({state:'visible',timeout:45000});
 await thumb.tap();await q.locator('#document-preview[open]').waitFor();await q.waitForFunction(()=>!document.getElementById('document-preview-image').hidden&&document.getElementById('document-preview-image').naturalWidth>0);await q.locator('#document-zoom').click();assert.equal(await q.locator('#document-zoom').getAttribute('aria-pressed'),'true');await shot(q,'390-immagine-interna');await q.keyboard.press('Escape');await q.locator('#document-preview').waitFor({state:'hidden'});
 assert.equal(await q.locator('#documents-search').inputValue(),'Immagine');assert.equal(await thumb.evaluate(n=>n===document.activeElement),true);
 await q.locator('#documents-search').fill('non visualizzabile');const bad=q.getByRole('button',{name:'Apri file PDF: '+badTitle});await bad.click();await q.getByText('Anteprima PDF non disponibile. Puoi scaricare il PDF.',{exact:true}).waitFor({timeout:45000});assert.ok(await q.getByRole('link',{name:'Scarica PDF'}).isVisible());await shot(q,'390-pdf-fallback');await q.locator('#document-preview').getByRole('button',{name:'Chiudi',exact:true}).click();await q.locator('#document-preview').waitFor({state:'hidden'});
 await q.locator('#documents-search').fill('');await q.locator('.document-row').filter({has:q.getByRole('heading',{name:badTitle,exact:true})}).scrollIntoViewIfNeeded();await q.locator('.document-row').filter({has:q.getByRole('heading',{name:badTitle,exact:true})}).getByText('Anteprima non disponibile',{exact:true}).waitFor({timeout:45000});
 // Responsive consultation and the genuine shared header/choice picker.
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){
  const label=width+'-'+theme+'-'+zoom,c=await ctx(width,theme,'DEMO2'),page=await c.newPage();await consult(page);await waitRow(page,pdfTitle);await finishLoading(page);await scale(page,theme,zoom);await layout(page,label+'-raccolta');await documentHeader(page);
  await page.locator('#documents-filter-trigger').click();await page.locator('#documents-filter-choices').waitFor();await page.keyboard.press('Escape');await page.locator('#documents-filter-choices').waitFor({state:'hidden'});await shot(page,label+'-raccolta');await c.close();
 }
 await q.bringToFront();const menu=q.locator('#nav-more');if(!await menu.evaluate(e=>e.open))await menu.locator('summary').click();await q.locator('#btn-logout').click();await q.waitForURL(/\/login\.html/);
 assert.equal((await m.request.get(base+'/api/documents/'+pdfId+'/file')).status(),401);assert.equal((await m.request.get(base+'/api/documents/'+pdfId+'/download')).status(),401);
 const guest=await ctx(390,'light');assert.equal((await guest.request.get(base+'/api/documents/'+pdfId+'/file')).status(),401);assert.equal((await guest.request.get(base+'/api/documents/'+pdfId+'/download')).status(),401);await guest.close();
 await p.bringToFront();const badRow=p.locator('.document-row').filter({has:p.getByRole('heading',{name:badTitle,exact:true})});await badRow.getByRole('button',{name:'Elimina',exact:true}).click();await p.getByRole('alertdialog').getByRole('button',{name:'Elimina',exact:true}).click();await badRow.waitFor({state:'detached'});await finishLoading(p);
 console.log('DOCUMENT_BROWSER_OK '+JSON.stringify({layouts:results.length,uploadBytes:pdfBytes.length,pdfPreview:true,pdfPages:2,imagePreview:true,sharedHeader:true,hidden:true,zoom:true,loginReturn:true,home:true,download:true,search:true,back:true,fallback:true,logout:true,delete:true}));
}finally{await writeFile(output+'/results.json',JSON.stringify(results,null,2));await Promise.all(contexts.map(c=>c.close().catch(()=>{})));await browser.close();}
