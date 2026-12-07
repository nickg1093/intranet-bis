import {Router,raw} from 'express';
import {documentCollection,documentAccess,assertDocumentFile,assertDocumentMutation,documentWriteGate} from '../services/document-authorization.js';
import {getDocumentStore,MAX_DOCUMENT_BYTES} from '../services/documents-store.js';
import {invalidateDocumentNotifications} from '../services/document-notifications.js';
export function createDocumentsRouter(store=getDocumentStore){
 const router=Router();
 const authorize=req=>plan=>assertDocumentMutation(req.user.id,plan);
 let activeTransfers=0;
 function transfer(req,res,next){if(activeTransfers>=2)return res.status(503).json({error:'Archivio occupato. Riprova tra poco.'});activeTransfers++;let released=false;const release=()=>{if(!released){released=true;activeTransfers--;}};res.once('finish',release);res.once('close',release);next();}
 const run=fn=>async(req,res)=>{try{await fn(req,res,store());}catch(e){const status=e.documentStatus||503;res.status(status).json({error:e.documentStatus?e.message:'Archivio documenti temporaneamente non disponibile. Ricarica per verificare l’esito prima di riprovare.'});}};
 const revision=req=>{if(req.get('X-Documents-Account')!==String(req.user.id))throw Object.assign(Error('Account cambiato. Ricarica la raccolta.'),{documentStatus:409});const v=req.get('X-Documents-Revision');if(!/^\d{1,15}$/.test(v||''))throw Object.assign(Error('Revisione mancante.'),{documentStatus:400});return Number(v);};
 router.use((req,res,next)=>{res.set('Cache-Control','private, no-store').set('X-Robots-Tag','noindex, nofollow');next();});
 router.get('/access',(req,res)=>res.json(documentAccess(req.user.id)));
 router.get('/',run(async(req,res,s)=>res.json(documentCollection(req.user.id,await s.list(true),req.query.gestione==='1'))));
 const serveFile=attachment=>run(async(req,res,s)=>{
  const verify=doc=>assertDocumentFile(req.user.id,doc,attachment?'download':'preview');
  const {item,bytes}=await s.file(req.params.id,true,verify);
  // Inline PDF/image only. Never serve active HTML/SVG or a user supplied filename.
  const ext={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[item.mime];
  res.set('Content-Type',item.mime).set('Content-Disposition',(attachment?'attachment':'inline')+'; filename="documento.'+ext+'"').set('Content-Security-Policy',"default-src 'none'; sandbox; frame-ancestors 'none'").set('X-Content-Type-Options','nosniff');
  res.send(bytes);
 });
 router.get('/:id/file',transfer,serveFile(false));
 router.get('/:id/download',transfer,serveFile(true));
 const upload=raw({type:'application/octet-stream',limit:MAX_DOCUMENT_BYTES});
 const fileMeta=req=>{let body;try{body=JSON.parse(Buffer.from(req.get('X-Documents-Metadata')||'','base64').toString('utf8'));}catch{throw Object.assign(Error('Metadati non validi.'),{documentStatus:400});}return body;};
 router.post('/',documentWriteGate('upload'),transfer,upload,run(async(req,res,s)=>{await s.upload(revision(req),fileMeta(req),req.body,undefined,authorize(req));invalidateDocumentNotifications();res.status(201).json({saved:true});}));
 router.put('/order',documentWriteGate('reorder'),run(async(req,res,s)=>{await s.reorder(revision(req),req.body.ids,authorize(req));res.json({saved:true});}));
 router.put('/:id/file',documentWriteGate('replace'),transfer,upload,run(async(req,res,s)=>{await s.upload(revision(req),fileMeta(req),req.body,req.params.id,authorize(req));invalidateDocumentNotifications();res.json({saved:true});}));
 router.patch('/:id',documentWriteGate('edit','publish','hide'),run(async(req,res,s)=>{await s.edit(revision(req),req.params.id,req.body,authorize(req));invalidateDocumentNotifications();res.json({saved:true});}));
 router.delete('/:id',documentWriteGate('delete'),run(async(req,res,s)=>{await s.remove(revision(req),req.params.id,authorize(req));invalidateDocumentNotifications();res.json({saved:true});}));
 router.use((err,req,res,next)=>{if(err.type==='entity.too.large')return res.status(413).json({error:'Il file supera 15 MB.'});next(err);});
 return router;
}
export default createDocumentsRouter();
