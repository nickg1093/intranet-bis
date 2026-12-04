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
export async function inspectPdf(file,metadata={}){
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
  const pages=stdout.split('\f');if(pages.at(-1)==='')pages.pop();
  // Extraction can succeed while a scan or an embedded image contains unread text.
  // Never infer absence of relevance from this alone; complete only when operator validates.
  const complete=metadata.verifiedText===true&&pages.length===count&&!stderr.trim();
  // Store every extractable page, not just selected paragraphs. Explicitly flag bounded/blank pages.
  let remaining=160000;
  const textPages=pages.slice(0,MAX_PAGES).map((text,index)=>{
   const clean=text.replace(/\u0000/g,'').replace(/([\p{L}])-\s*\r?\n\s*([\p{L}])/gu,'$1$2').replace(/\s+/g,' ').trim();
   const part=clean.slice(0,remaining);remaining-=part.length;
   return {page:index+1,text:part,truncated:part.length<clean.length};
  });
  const textStatus=pages.length===count&&textPages.every(p=>p.text.length>=40&&!p.truncated)&&!stderr.trim()?'testo indicizzato':'testo parziale o scansione';
  return {sha256,pageCount:count,textPages,textStatus,textCheckedAt:new Date().toISOString(),extraction:pages.length===count?'testo estratto, verifica necessaria':'estrazione parziale',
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
