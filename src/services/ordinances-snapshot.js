// Optional read-only snapshot, strictly independent of the authenticated user database.
import {readArchive} from './ordinances-archive.js';
export async function combineOrdinances(snapshot,file=process.env.ORDINANCES_ARCHIVE_PATH){
 if(!file)return {...snapshot,archiveStatus:'non configurato'};
 try{
  const archive=await readArchive(file);
  const known=new Map();
  for(const record of archive.records){
   const old=known.get(record.id);
   if(!old||String(record.lastSeen)>String(old.lastSeen))known.set(record.id,record);
  }
  const current=new Set(snapshot.records.map(r=>r.id));
  const records=snapshot.records.map(r=>{
   const historical=known.get(r.id);
   // No assumption that the live URL still points to the same content.
   return historical?{...r,previousAnalysis:historical.analysis,previousCheckedAt:historical.lastSeen,previousExtraction:historical.extraction}:r;
  });
  const pending={};
  for(const r of known.values()){
   if(current.has(r.id))continue;
   const relevant=r.source==='comune'?r.relevance==='riferimento alla linea':r.relevance==='riferimento alla linea'||r.relevance==='area di possibile interesse'||!!r.analysis?.zones?.length;
   if(relevant)records.push({...r,archived:true});
   else if(!['fuori ambito','nessun riferimento esplicito'].includes(r.relevance))pending[r.source]=(pending[r.source]||0)+1;
  }
  return {...snapshot,records,pending,archiveStatus:'archivio consultabile',partial:true};
 }catch{return {...snapshot,archiveStatus:'archivio non disponibile',partial:true}}
}
