// Optional read-only snapshot, strictly independent of the authenticated user database.
import {readArchive} from './ordinances-archive.js';
import {ordinanceCoverage} from './ordinances-coverage.js';
import {analyzeOrdinance} from './ordinances-analysis.js';
import {configuredRemoteArchive} from './ordinances-remote.js';
import {fileURLToPath} from 'node:url';
const BUNDLED=fileURLToPath(new URL('../../resources/ordinances-public.json',import.meta.url));
export function prepareArchivedRecord(r){
 const coverage=ordinanceCoverage(r);if(coverage==='estranea')return null;
 const titleAnalysis=analyzeOrdinance({source:r.source,title:r.description,ambito:r.ambito,luogo:r.luogo});
 return {...r,archived:true,coverage,indexZones:titleAnalysis.zones,relevance:titleAnalysis.explicit?'riferimento alla linea':r.relevance,analysis:r.analysis?.operativePeriods!==undefined?r.analysis:(r.analysis||titleAnalysis)};
}
export async function combineOrdinances(snapshot,file=process.env.ORDINANCES_ARCHIVE_PATH,remote=configuredRemoteArchive(),bundled=process.env.NODE_ENV==='production'?BUNDLED:null){
 if(!file&&!remote&&!bundled)return {...snapshot,archiveStatus:'non configurato'};
 try{
  let archive,archiveStatus;
  if(file){archive=await readArchive(file);archiveStatus='archivio consultabile'}
  else if(remote){const result=await remote.refresh();archive=result.archive;archiveStatus=result.status;}
  if(!archive&&bundled){archive=await readArchive(bundled);archiveStatus='copia di riserva del deploy (vedi data acquisizione)';}
  if(!archive)return {...snapshot,archiveStatus:archiveStatus||'archivio non disponibile',partial:true};

  const known=new Map();
  for(const record of archive.records){
   const old=known.get(record.id);
   if(!old||String(record.lastSeen)>String(old.lastSeen)||(record.lastSeen===old.lastSeen&&String(record.textCheckedAt||'')>String(old.textCheckedAt||'')))known.set(record.id,record);
  }
  const current=new Set(snapshot.records.map(r=>r.id));
  const records=snapshot.records.map(r=>{
   const historical=known.get(r.id);
   // No assumption that the live URL still points to the same content.
   return historical?{...r,previousAnalysis:historical.analysis,previousCheckedAt:historical.lastSeen,previousExtraction:historical.extraction,previousTextPages:historical.textPages,previousTextStatus:historical.textStatus}:r;
  });
  const pending={};
  for(const r of known.values()){
   if(current.has(r.id))continue;
   const prepared=prepareArchivedRecord(r);if(!prepared)continue;
   records.push(prepared);
   if(prepared.coverage==='da verificare')pending[r.source]=(pending[r.source]||0)+1;
  }
  return {...snapshot,records,pending,archiveStatus,sources:(snapshot.sources||[]).map(s=>({...s,status:archive.checks?.[s.id]&&s.mode==='manual'?'metadati acquisiti (vedi data)':s.status,archiveCheck:archive.checks?.[s.id]||null})),partial:true};
 }catch{return {...snapshot,archiveStatus:'archivio non disponibile',partial:true}}
}
