// In-memory fake of Git object API; no access to real data, credentials or network.
import {createHash} from 'node:crypto';
import {createDocumentStore} from '../src/services/documents-store.js';
export const TEST_KEY=Buffer.alloc(32,27);
export const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
export function makePdf(size=3*1024*1024,pages=1){
 // Structurally valid small PDF plus a large comment; fixture is never a real document.
 const prefix='%PDF-1.4\n';
 let text=prefix+'%'+('x'.repeat(size-prefix.length-1024))+'\n',offsets=[0];
 const pageObjects=Array.from({length:pages},()=> '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>');
 for(const obj of ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids ['+pageObjects.map((_,i)=>(i+3)+' 0 R').join(' ')+'] /Count '+pages+' >>',...pageObjects]){offsets.push(Buffer.byteLength(text));text+=offsets.length-1+' 0 obj\n'+obj+'\nendobj\n';}
 const xref=Buffer.byteLength(text);
 text+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return Buffer.from(text);
}
export function makeDocumentFixture(){
 const blobs=new Map(),trees=new Map(),commits=new Map();let ref=null,failNext=false,sequence=0;
 const oid=()=>String(++sequence).padStart(40,'0');
 const error=(status)=>{throw Object.assign(Error('fixture '+status),{status});};
 async function request(path,{method='GET',body,allow404=false}={}){
  if(path==='/git/ref/heads/intranet-documents-data'&&method==='GET')return ref?{object:{sha:ref}}:allow404?null:error(404);
  if(path.startsWith('/git/commits/')&&method==='GET')return commits.get(path.split('/').at(-1))||error(404);
  if(path.startsWith('/contents/documents-v1/index.enc?ref=')){const hash=path.split('=').at(-1),sha=trees.get(commits.get(hash)?.tree.sha)?.get('documents-v1/index.enc');return sha?{sha}:allow404?null:error(404);}
  if(path.startsWith('/git/blobs/')&&method==='GET'){const b=blobs.get(path.split('/').at(-1));return b?{content:b.toString('base64')}:error(404);}
  if(path==='/git/blobs'&&method==='POST'){const bytes=Buffer.from(body.content,'base64'),sha=createHash('sha1').update(bytes).digest('hex');blobs.set(sha,bytes);return {sha};}
  if(path==='/git/trees'&&method==='POST'){const sha=oid(),entries=new Map(trees.get(body.base_tree)||[]);for(const e of body.tree){if(e.sha===null)entries.delete(e.path);else entries.set(e.path,e.sha);}trees.set(sha,entries);return {sha};}
  if(path==='/git/commits'&&method==='POST'){const sha=oid();commits.set(sha,{tree:{sha:body.tree},parents:body.parents});return {sha};}
  if(path==='/git/refs'&&method==='POST'){if(ref)error(422);if(failNext){failNext=false;error(503);}ref=body.sha;return {object:{sha:ref}};}
  if(path==='/git/refs/heads/intranet-documents-data'&&method==='PATCH'){if(failNext){failNext=false;error(503);}if(commits.get(body.sha)?.parents[0]!==ref||body.force!==false)error(422);ref=body.sha;return {object:{sha:ref}};}
  throw Error('Unexpected fake Git request '+method+' '+path);
 }
 const newStore=()=>createDocumentStore({request,encryptionKey:()=>TEST_KEY});
 return {store:newStore(),newStore,blobs,head:()=>ref,failWrite:()=>{failNext=true;}};
}
