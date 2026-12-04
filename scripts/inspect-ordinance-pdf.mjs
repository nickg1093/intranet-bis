// Offline-only PDF extraction. Never imported by the HTTP server.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {open,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {analyzeOrdinance} from '../src/services/ordinances-analysis.js';
const execute=promisify(execFile), MAX_BYTES=8*1024*1024, MAX_PAGES=100;
// OCR is only a fallback for pages without usable embedded text. All work is offline,
// bounded per document and process, and never runs on the production HTTP server.
let ocrBudget=8;
const usable=text=>typeof text==='string'&&text.replace(/\s/g,'').length>=35&&/\p{L}{3}/u.test(text);
export async function recoverScannedPages(pages,{enabled=false,maxPages=2,remaining=()=>ocrBudget,consume=()=>{ocrBudget--},recognize,previous=[]}={}){
 const recovered=[...pages],methods=pages.map(()=> 'pdf'),attempted=[];
 const prior=new Map(previous.filter(p=>Number.isInteger(p.page)&&p.page>=1&&p.page<=pages.length).map(p=>[p.page,p]));
 const tried=new Set(previous.filter(p=>p.ocrTried||p.method==='ocr').map(p=>p.page));
 for(let i=0;i<pages.length;i++){
  const p=prior.get(i+1);
  if(!usable(recovered[i])&&p?.method==='ocr'&&!p.truncated&&usable(p.text)){recovered[i]=p.text;methods[i]='ocr'}
 }
 if(!enabled)return {pages:recovered,methods,attempted,tried:[...tried]};
 const missing=pages.map((_,i)=>i).filter(i=>!usable(recovered[i])).sort((a,b)=>Number(tried.has(a+1))-Number(tried.has(b+1))||a-b);
 for(const i of missing){
  if(attempted.length>=maxPages||remaining()<=0)break;
  consume();attempted.push(i+1);tried.add(i+1);
  try{
   const text=await recognize(i+1);
   if(usable(text)&&text.trim().length>String(pages[i]||'').trim().length){recovered[i]=text;methods[i]='ocr'}
  }catch{/* Leave the original page visible as incomplete. */}
 }
 return {pages:recovered,methods,attempted,tried:[...tried]};
}
export async function inspectPdf(file,metadata={}, {previousPages=[],previousSha256=null}={}){
 const fd=await open(file,'r');
 let bytes;
 try{
  const stat=await fd.stat();
  if(!stat.isFile()||stat.size<5||stat.size>MAX_BYTES)throw Error('Dimensione PDF non supportata');
  const buf=Buffer.alloc(stat.size+1);
  let total=0;while(total<buf.length){const {bytesRead}=await fd.read(buf,total,buf.length-total,null);if(!bytesRead)break;total+=bytesRead}
  if(total!==stat.size||buf.subarray(0,5).toString()!=='%PDF-')throw Error('File non riconosciuto o modificato durante la lettura');
  bytes=buf.subarray(0,total);
 }finally{await fd.close()}
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const dir=await mkdtemp(join(tmpdir(),'ali-ordinances-'));
 try{
  const path=join(dir,'input.pdf');await writeFile(path,bytes,{mode:0o600});
  const options={timeout:10000,maxBuffer:4*1024*1024,encoding:'utf8',env:{...process.env,LC_ALL:'C'}};
  const info=await execute('pdfinfo',[path],options);
  const count=Number(/^Pages:\s*(\d+)\s*$/m.exec(info.stdout)?.[1]);
  if(!Number.isInteger(count)||count<1||count>MAX_PAGES)throw Error('Numero pagine non supportato');
  const {stdout,stderr}=await execute('pdftotext',['-layout','-enc','UTF-8',path,'-'],options);
  const rawPages=stdout.split('\f');if(rawPages.at(-1)==='')rawPages.pop();
  // Preserve page numbering, including blank/scanned pages at the end.
  const sourcePages=Array.from({length:count},(_,i)=>rawPages[i]||'');
  const recovered=await recoverScannedPages(sourcePages,{enabled:process.env.ORDINANCES_OCR==='1',previous:previousSha256===sha256?previousPages.filter(p=>!p.pdfSha256||p.pdfSha256===sha256):[],recognize:async page=>{
   const raster=join(dir,'scan-'+page);
   try{
    await execute('pdftoppm',['-f',String(page),'-l',String(page),'-r','170','-scale-to','1800','-gray','-png','-singlefile',path,raster],{...options,timeout:6000});
    const result=await execute('tesseract',[raster+'.png','stdout','-l','ita','--psm','3'],{...options,timeout:10000,env:{...options.env,OMP_THREAD_LIMIT:'1'}});
    return result.stdout;
   }finally{await rm(raster+'.png',{force:true})}
  }});
  const pages=recovered.pages;
  // Extraction can succeed while a scan or an embedded image contains unread text.
  // Never infer absence of relevance from this alone; complete only when operator validates.
  const complete=metadata.verifiedText===true&&rawPages.length===count&&!stderr.trim()&&!recovered.methods.includes('ocr');
  // Store every extractable page, not just selected paragraphs. Explicitly flag bounded/blank pages.
  let remaining=160000;
  const textPages=pages.slice(0,MAX_PAGES).map((text,index)=>{
   const clean=text.replace(/\u0000/g,'').replace(/([\p{L}])-\s*\r?\n\s*([\p{L}])/gu,'$1$2').replace(/\s+/g,' ').trim();
   const part=clean.slice(0,remaining);remaining-=part.length;
   return {page:index+1,text:part,truncated:part.length<clean.length,method:recovered.methods[index],ocrTried:recovered.tried.includes(index+1),pdfSha256:sha256};
  });
  const textStatus=textPages.length===count&&textPages.every(p=>usable(p.text)&&!p.truncated)&&!stderr.trim()?'testo indicizzato':'testo parziale o scansione';
  return {sha256,pageCount:count,textPages,textStatus,ocrPages:recovered.methods.filter(m=>m==='ocr').length,ocrAttempted:recovered.attempted.length,textCheckedAt:new Date().toISOString(),extraction:recovered.methods.includes('ocr')?'testo estratto anche con OCR; verificare originale':textStatus==='testo indicizzato'?'testo estratto, verifica necessaria':'estrazione parziale',
    analysis:analyzeOrdinance({...metadata,pages,complete})};
 }finally{await rm(dir,{recursive:true,force:true})}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [file,source,ambito='',luogo='']=process.argv.slice(2);
 if(!file||!['comune','laguna','capitaneria','provveditorato'].includes(source)){
  console.error('Uso: node scripts/inspect-ordinance-pdf.mjs FILE.pdf ENTE [AMBITO] [LUOGO]');process.exitCode=2;
 }else{
  try{console.log(JSON.stringify(await inspectPdf(file,{source,ambito,luogo}),null,2))}
  catch(e){console.error('PDF non analizzato:',e.message);process.exitCode=1}
 }
}
