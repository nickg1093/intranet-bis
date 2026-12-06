import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {PNG,makePdf} from './document-store-fixture.mjs';
const base=process.env.REVIEW_BASE_URL||'http://127.0.0.1:3135';assert.equal(new URL(base).hostname,'127.0.0.1');
const output='work/documents-browser';await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.REVIEW_BROWSER_CHANNEL||'chrome'});
const results=[],contexts=[],sessions=new Map();
async function ctx(width,theme,account){const c=await browser.newContext({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,colorScheme:theme,serviceWorkers:'block',storageState:account?sessions.get(account):undefined});contexts.push(c);await c.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());return c;}
const shot=(p,name)=>p.screenshot({path:output+'/'+name+'.png',fullPage:true});
async function scale(p,theme,zoom){await p.evaluate(({theme,zoom})=>{document.documentElement.dataset.theme=theme;document.documentElement.style.fontSize=zoom+'%';},{theme,zoom});await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));}
async function login(c,matricola){if(!sessions.has(matricola)){const r=await c.request.post(base+'/api/auth/login',{data:{matricola,password:'DemoPassword!8'}});assert.equal(r.status(),200);sessions.set(matricola,await c.storageState());}}
async function layout(p,label){const g=await p.evaluate(()=>{const card=document.querySelector('.auth-card'),footer=document.querySelector('.legal-footer'),form=[...document.querySelectorAll('.auth-form')].find(n=>n.getClientRects().length),r=n=>{const x=n.getBoundingClientRect();return {left:x.left,right:x.right,top:x.top+scrollY,bottom:x.bottom+scrollY}};return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,card:card&&r(card),footer:footer&&r(footer),form:form&&r(form)};});assert.ok(g.scrollWidth<=g.width+1,label+' horizontal overflow '+JSON.stringify(g));if(g.card){assert.ok(g.card.left>=-1&&g.card.right<=g.width+1);assert.ok(g.footer.top>=g.card.bottom-1,label+' footer overlap');assert.ok(g.form.bottom<=g.card.bottom+1,label+' form clipped');}results.push({label,...g});}
async function documentHeader(page){
 const topBar=page.locator('.top-nav');
 assert.equal(await page.locator('link[rel="manifest"]').getAttribute('href'),'/manifest.webmanifest');
 assert.equal(await topBar.locator('.app-brand-icon').getAttribute('src'),'/icons/app-icon.svg?v=3');
 const more=topBar.getByRole('button',{name:'Altre azioni'});
 if(await more.isVisible())await more.click();
 for(const name of ['Indietro','Home','Cambia tema','Aggiorna']){
  const control=topBar.getByRole(/^(Home|Indietro)$/.test(name)?'link':'button',{name});
  const box=await control.boundingBox();
  assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=0&&box.x+box.width<=page.viewportSize().width+1,name+' outside responsive header');
 }
 if(await more.isVisible())await more.press('Escape');
}
try{
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){
  const label=width+'-'+theme+'-'+zoom,c=await ctx(width,theme),p=await c.newPage();await p.goto(base+'/login.html');await scale(p,theme,zoom);
  await layout(p,label+'-login');await shot(p,label+'-login');await p.locator('#show-register').click();await p.locator('#form-register').waitFor();
  await layout(p,label+'-register');await p.locator('#show-login').scrollIntoViewIfNeeded();assert.ok(await p.locator('#show-login').isVisible());await shot(p,label+'-register');await c.close();
 }
 // Actual login return path, admin CRUD through the real UI.
 const a=await ctx(390,'dark'),p=await a.newPage();await p.goto(base+'/login.html');await p.locator('#login-documents').click();await p.waitForURL(/login\.html\?returnTo=/);
 await p.locator('#login-matricola').fill('DEMO');await p.locator('#login-password').fill('DemoPassword!8');await p.locator('#form-login [type=submit]').click();await p.waitForURL(base+'/documenti');await p.locator('#documents-manage').waitFor();sessions.set('DEMO',await a.storageState());
 await p.locator('#documents-manage').click();await p.locator('#documents-editor').waitFor();
 async function add(title,file){await p.locator('#document-title').fill(title);await p.locator('#document-file').setInputFiles(file);await p.locator('#document-save').click();await p.locator('.document-row h2').filter({hasText:title}).waitFor();await p.locator('#ui-loading').waitFor({state:'hidden'});}
 const pdfBytes=makePdf();
 assert.ok(pdfBytes.length>2.9*1024*1024);
 await add('PDF dimostrativo',{name:'documento.pdf',mimeType:'application/pdf',buffer:pdfBytes});
 await add('Immagine dimostrativa',{name:'immagine.png',mimeType:'image/png',buffer:PNG});
 await p.locator('#documents-filter-trigger').click();await p.locator('#documents-filter-choices').waitFor();await shot(p,'390-filtri');await p.keyboard.press('Escape');await p.locator('#documents-filter-choices').waitFor({state:'hidden'});assert.equal(await p.locator('#documents-filter-trigger').evaluate(n=>n===document.activeElement),true);
 await p.getByRole('button',{name:'Sposta su Immagine dimostrativa'}).click();await p.waitForFunction(()=>document.querySelector('.document-row h2')?.textContent==='Immagine dimostrativa');await p.locator('#ui-loading').waitFor({state:'hidden'});
 const image=p.locator('.document-row').filter({hasText:'Immagine dimostrativa'});await image.getByRole('button',{name:'Modifica',exact:true}).click();await p.locator('#document-visible').uncheck();await p.locator('#document-save').click();await image.getByText('Nascosto',{exact:false}).waitFor();await p.locator('#ui-loading').waitFor({state:'hidden'});
 await shot(p,'390-gestione');
 const m=await ctx(390,'light');await login(m,'DEMO2');const q=await m.newPage();await q.goto(base+'/documenti');await q.getByRole('heading',{name:'PDF dimostrativo'}).waitFor();assert.equal(await q.getByText('Immagine dimostrativa',{exact:true}).count(),0);assert.equal(await q.locator('#documents-manage').isVisible(),false);
 await image.getByRole('button',{name:'Modifica',exact:true}).click();await p.locator('#document-visible').check();await p.locator('#document-save').click();await image.getByText('Nascosto',{exact:false}).waitFor({state:'hidden'});await p.locator('#ui-loading').waitFor({state:'hidden'});
 await q.reload();
 const openPdf=q.getByRole('link',{name:/Apri file PDF: PDF dimostrativo/});
 assert.equal(await openPdf.locator('use').getAttribute('href'),'/icons/sprite.svg#i-file-pdf');
 const [pdf]=await Promise.all([q.waitForEvent('popup'),openPdf.click()]);
 const isViewer=frame=>frame.url().startsWith('chrome-extension://');
 const viewer=pdf.frames().find(isViewer)||await pdf.waitForEvent('framenavigated',{predicate:isViewer});
 await viewer.waitForFunction(()=>document.querySelector('pdf-viewer')?.documentDimensions?.pageDimensions?.length===1);
 await shot(pdf,'390-pdf');await pdf.close();
 const openImage=q.getByRole('button',{name:/Apri file immagine: Immagine dimostrativa/});
 assert.equal(await openImage.locator('use').getAttribute('href'),'/icons/sprite.svg#i-file-image');
 await openImage.click();await q.locator('#document-preview[open]').waitFor();await q.waitForFunction(()=>document.getElementById('document-preview-image').naturalWidth>0);await q.locator('#document-zoom').click();assert.equal(await q.locator('#document-zoom').getAttribute('aria-pressed'),'true');await shot(q,'390-immagine');await q.keyboard.press('Escape');await q.locator('#document-preview').waitFor({state:'hidden'});
 // Check consultation at each viewport and zoom with actual shared choice.
 for(const width of [320,390,1280])for(const theme of ['light','dark'])for(const zoom of [100,200]){
  const label=width+'-'+theme+'-'+zoom,c=await ctx(width,theme,'DEMO2'),page=await c.newPage();await page.goto(base+'/documenti');await page.getByRole('heading',{name:'PDF dimostrativo'}).waitFor();await scale(page,theme,zoom);await layout(page,label+'-raccolta');await documentHeader(page);await page.locator('#documents-filter-trigger').click();await page.locator('#documents-filter-choices').waitFor();await page.keyboard.press('Escape');await page.locator('#documents-filter-choices').waitFor({state:'hidden'});await shot(page,label+'-raccolta');await c.close();
 }
 await p.goto(base+'/');await p.locator('#home-documenti').waitFor();await p.locator('#home-documenti').click();await p.waitForURL(base+'/documenti');await p.locator('#documents-manage').waitFor();
 console.log('DOCUMENT_BROWSER_OK '+JSON.stringify({layouts:results.length,uploadBytes:pdfBytes.length,pdfPreview:true,imagePreview:true,header:true,hidden:true,zoom:true,loginReturn:true,home:true}));
}finally{await writeFile(output+'/results.json',JSON.stringify(results,null,2));await Promise.all(contexts.map(c=>c.close().catch(()=>{})));await browser.close();}
