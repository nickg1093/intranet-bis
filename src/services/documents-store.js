import {createCipheriv,createDecipheriv,randomBytes,randomUUID,hkdfSync,createHash} from 'node:crypto';
import {getDataEncryptionKey} from '../config/master-key.js';
const BRANCH='intranet-documents-data', PREFIX='documents-v1/', MANIFEST=PREFIX+'index.enc';
export const MAX_DOCUMENT_BYTES=15*1024*1024,MAX_TOTAL_BYTES=150*1024*1024,MAX_DOCUMENTS=60;
const CHUNK=1024*1024, MAGIC=Buffer.from('ALIDOC01');
const fail=(message,status=400)=>{throw Object.assign(Error(message),{documentStatus:status});};
const key=()=>Buffer.from(hkdfSync('sha256',getDataEncryptionKey(),Buffer.from('ALI Utility'),Buffer.from('documents-v1'),32));
export function encryptDocument(bytes,k,aad){const nonce=randomBytes(12),c=createCipheriv('aes-256-gcm',k,nonce);c.setAAD(Buffer.from(aad));const b=Buffer.concat([c.update(bytes),c.final()]);return Buffer.concat([MAGIC,nonce,c.getAuthTag(),b]);}
export function decryptDocument(bytes,k,aad){if(bytes.length<36||!bytes.subarray(0,8).equals(MAGIC))throw Error('Formato archivio non valido');const d=createDecipheriv('aes-256-gcm',k,bytes.subarray(8,20));d.setAAD(Buffer.from(aad));d.setAuthTag(bytes.subarray(20,36));return Buffer.concat([d.update(bytes.subarray(36)),d.final()]);}
export function documentMime(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>MAX_DOCUMENT_BYTES)fail('Il file deve essere di massimo 15 MB.',413);
 if(bytes.subarray(0,5).toString()==='%PDF-'&&bytes.subarray(Math.max(0,bytes.length-2048)).includes(Buffer.from('%%EOF')))return 'application/pdf';
 if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.subarray(12,16).toString()==='IHDR')return 'image/png';
 if(bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217)return 'image/jpeg';
 if(bytes.length>=16&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'&&bytes.readUInt32LE(4)+8===bytes.length)return 'image/webp';
 fail('Formato non supportato. Usa PDF, JPEG, PNG o WebP.',415);
}
function metadata(body,old={}){
 if(!body||typeof body!=='object'||Array.isArray(body))fail('Metadati non validi.');
 if(body.title!==undefined&&typeof body.title!=='string'||body.description!==undefined&&typeof body.description!=='string')fail('Metadati non validi.');
 const title=typeof body.title==='string'?body.title.trim():old.title;
 const description=typeof body.description==='string'?body.description.trim():old.description||'';
 const visible=body.visible===undefined?old.visible??true:body.visible;
 if(typeof title!=='string'||!title||title.length>120||description.length>1000||typeof visible!=='boolean')fail('Titolo, descrizione o visibilità non validi.');
 return {title,description,visible};
}
// A publication event is created only on transition to visible; ordinary edits retain it.
function publication(info,old){return info.visible&&!old?.visible?{publication_id:randomUUID(),published_at:new Date().toISOString()}:{...(old?.publication_id?{publication_id:old.publication_id,published_at:old.published_at}:{})};}
const publicRecord=({id,title,description,visible,mime,size,updated_at})=>({id,title,description,visible,mime,size,updated_at});
export function createDocumentStore({request,encryptionKey=key}){
 let queue=Promise.resolve();
 const serialized=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p;};
 const call=(path,options)=>request(path,options);
 const readBlob=async sha=>Buffer.from((await call('/git/blobs/'+sha)).content,'base64');
 async function head(){
  const ref=await call('/git/ref/heads/'+BRANCH,{allow404:true});
  if(!ref)return {sha:null,tree:null,data:{revision:0,items:[]}};
  const commit=await call('/git/commits/'+ref.object.sha);
  const item=await call('/contents/'+MANIFEST+'?ref='+ref.object.sha,{allow404:true});
  const data=item?JSON.parse(decryptDocument(await readBlob(item.sha),encryptionKey(),MANIFEST).toString()):{revision:0,items:[]};
  if(!item||!Array.isArray(data.items)||!Number.isSafeInteger(data.revision)||data.revision<1)throw Error('Indice non valido');
  return {sha:ref.object.sha,tree:commit.tree.sha,data};
 }
 async function putBlob(bytes){return (await call('/git/blobs',{method:'POST',body:{encoding:'base64',content:bytes.toString('base64')}})).sha;}
 async function save(current,items,entries,verify){
  const next={revision:current.data.revision+1,items};
  const sha=await putBlob(encryptDocument(Buffer.from(JSON.stringify(next)),encryptionKey(),MANIFEST));
  const all=[...entries,{path:MANIFEST,mode:'100644',type:'blob',sha}];
  const tree=await call('/git/trees',{method:'POST',body:{...(current.tree?{base_tree:current.tree}:{}),tree:all}});
  const commit=await call('/git/commits',{method:'POST',body:{message:'Aggiorna raccolta documenti cifrata',tree:tree.sha,parents:current.sha?[current.sha]:[]}});
  // Dopo i trasferimenti asincroni, controlla ancora prima di pubblicare il nuovo riferimento.
  verify();
  if(current.sha)await call('/git/refs/heads/'+BRANCH,{method:'PATCH',body:{sha:commit.sha,force:false}});
  else await call('/git/refs',{method:'POST',body:{ref:'refs/heads/'+BRANCH,sha:commit.sha}});
  return next;
 }
 async function change(revision,fn){return serialized(async()=>{
  for(let n=0;n<4;n++){
   const h=await head();if(h.data.revision!==revision)fail('Raccolta aggiornata da un altro amministratore. Ricarica prima di modificare.',409);
   const {items,entries=[],verify=()=>{}}=await fn(h.data.items);
   if(items.length>MAX_DOCUMENTS||items.reduce((sum,d)=>sum+d.size,0)>MAX_TOTAL_BYTES)fail('Raccolta al limite: massimo 60 documenti e 150 MB complessivi.',413);
   verify();try{return await save(h,items,entries,verify);}catch(e){if(![409,422].includes(e.status)||n===3)throw e;}
  }
 });}
 async function upload(revision,body,bytes,id,authorize=()=>{}){
  const mime=documentMime(bytes),newId=id||randomUUID(),version=randomUUID(),chunks=[],entries=[];
  // Chunks are encrypted before leaving the server. Unreferenced blobs from a failed upload are never served.
  return change(revision,async items=>{
   const old=id?items.find(d=>d.id===id):null;if(id&&!old)fail('Documento non trovato.',404);
   const info=metadata(body,old||{});const verify=()=>authorize({operation:old?'replace':'upload',old:old?publicRecord(old):null,next:{id:newId,...info}});verify();if(items.length+(old?0:1)>MAX_DOCUMENTS||items.reduce((s,d)=>s+(d.id===id?0:d.size),bytes.length)>MAX_TOTAL_BYTES)fail('Limite della raccolta raggiunto.',413);
   if(!chunks.length){for(let start=0,index=0;start<bytes.length;start+=CHUNK,index++){
    const path=PREFIX+newId+'/'+version+'/'+index+'.enc',sha=await putBlob(encryptDocument(bytes.subarray(start,start+CHUNK),encryptionKey(),path));chunks.push({path,sha});entries.push({path,mode:'100644',type:'blob',sha});
   }}
   const item={id:newId,...info,...publication(info,old),mime,size:bytes.length,updated_at:new Date().toISOString(),hash:createHash('sha256').update(bytes).digest('hex'),chunks};
   return {verify,items:old?items.map(d=>d.id===id?item:d):[...items,item],entries:[...entries,...(old?.chunks||[]).map(c=>({path:c.path,mode:'100644',type:'blob',sha:null}))]};
  });
 }
 return {
  async publications(){const {data}=await head();return data.items.filter(d=>d.visible&&typeof d.publication_id==='string'&&typeof d.published_at==='string').map(({id,title,publication_id,published_at})=>({id,title,publication_id,published_at}));},
  async list(admin=false){const {data}=await head();return {revision:admin?data.revision:undefined,items:data.items.filter(d=>admin||d.visible).map(publicRecord),admin};},
  async file(id,admin=false,authorize=()=>{}){const {data}=await head(),item=data.items.find(d=>d.id===id&&(d.visible||admin));if(!item)fail('Documento non disponibile.',404);
   authorize(publicRecord(item));
   const parts=[];let size=0;for(const c of item.chunks){const part=decryptDocument(await readBlob(c.sha),encryptionKey(),c.path);size+=part.length;if(size>MAX_DOCUMENT_BYTES)throw Error('Limite archivio superato');parts.push(part);}
   const bytes=Buffer.concat(parts);if(size!==item.size||createHash('sha256').update(bytes).digest('hex')!==item.hash)throw Error('Integrità documento non verificata');
   authorize(publicRecord(item));return {item:publicRecord(item),bytes};
  },
  upload,
  async edit(revision,id,body,authorize=()=>{}){return change(revision,items=>{const old=items.find(d=>d.id===id);if(!old)fail('Documento non trovato.',404);const info=metadata(body,old);const verify=()=>authorize({operation:'edit',old:publicRecord(old),next:{id,...info}});verify();return {verify,items:items.map(d=>d.id===id?{...d,...info,...publication(info,old),updated_at:new Date().toISOString()}:d)};});},
  async reorder(revision,ids,authorize=()=>{}){return change(revision,items=>{const verify=()=>authorize({operation:'reorder',items:items.map(publicRecord)});verify();if(!Array.isArray(ids)||ids.length!==items.length||new Set(ids).size!==ids.length||ids.some(id=>!items.some(d=>d.id===id)))fail('Ordine non valido.');return {verify,items:ids.map(id=>items.find(d=>d.id===id))};});},
  async remove(revision,id,authorize=()=>{}){return change(revision,items=>{const old=items.find(d=>d.id===id);if(!old)fail('Documento non trovato.',404);const verify=()=>authorize({operation:'delete',old:publicRecord(old)});verify();return {verify,items:items.filter(d=>d.id!==id),entries:old.chunks.map(c=>({path:c.path,mode:'100644',type:'blob',sha:null}))};});}
 };
}
function githubRequest(){
 const token=process.env.GITHUB_TOKEN,repo=process.env.GITHUB_DATA_REPO;
 if(!token||!repo||!/^[-\w.]+\/[-\w.]+$/.test(repo))fail('Archivio documenti non configurato.',503);
 return async (path,{method='GET',body,allow404=false}={})=>{
  const response=await fetch('https://api.github.com/repos/'+repo+path,{method,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json','User-Agent':'ALI-Utility-documents'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
  if(allow404&&response.status===404)return null;
  if(!response.ok)throw Object.assign(Error('Archivio documenti non disponibile.'),{status:response.status});
  return response.json();
 };
}
let productionStore;
export function getDocumentStore(){return productionStore??=createDocumentStore({request:githubRequest()});}
// Explicit dependency injection for the loopback review fixture, never production.
export function setDocumentStoreForTest(store){if(process.env.NODE_ENV!=='test')throw Error('Solo test');productionStore=store;}
