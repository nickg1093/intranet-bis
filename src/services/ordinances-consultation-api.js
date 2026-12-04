// Read-only paginated consultation contract. Never expose archive paths or tokens.
import {configuredPartitionReader} from './ordinances-partition-remote.js';
import {prepareArchivedRecord} from './ordinances-snapshot.js';
import {sources} from './ordinances.service.js';
import {localDay} from '../../public/js/ordinances-periods.js';
const choices={source:['all','comune','capitaneria','laguna','provveditorato'],period:['all','today','future','past','unknown'],sort:['priority','published','number']};
export function parseConsultationQuery(raw={}){
 const out={};
 for(const [key,allowed] of Object.entries(choices)){
  const value=raw[key]??allowed[0];
  if(typeof value!=='string'||!allowed.includes(value))throw Error('Filtro non valido: '+key);
  out[key]=value;
 }
 for(const [key,max,def] of [['query',180,''],['zone',160,'all']]){
  const value=raw[key]??def;
  if(typeof value!=='string'||value.length>max||/[\u0000-\u001f]/.test(value))throw Error('Filtro non valido: '+key);
  out[key]=value.trim();
 }
 for(const [key,max,def,min] of [['offset',10000,0,0],['limit',20,20,1]]){
  const value=raw[key]??String(def);
  if(typeof value!=='string'||!/^\d{1,5}$/.test(value)||Number(value)<min||Number(value)>max)throw Error('Pagina non valida');
  out[key]=Number(value);
 }
 const snapshot=raw.snapshot??'';
 if(typeof snapshot!=='string'||snapshot&&!/^[a-f0-9]{64}$/.test(snapshot)||out.offset>0&&!snapshot)throw Error('Snapshot non valido');
 out.snapshot=snapshot;
 const day=raw.day??'';
 if(typeof day!=='string'||day&&!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Data non valida');
 out.day=day;
 return out;
}
export async function consultPartitioned(options,reader=configuredPartitionReader()){
 if(!reader)return null;
 const {snapshot,day:requestedDay,...filters}=options,day=localDay();
 if(filters.offset>0&&requestedDay!==day)return {conflict:true};
 const result=await reader.search({...filters,day,expectedSnapshot:filters.offset>0?snapshot:undefined,prepareRecord:prepareArchivedRecord});
 if(result.conflict||filters.offset>0&&snapshot!==result.snapshotId)return {conflict:true};
 const checks=result.checks||{};
 const lastSuccess=Math.max(0,...Object.values(checks).map(x=>Date.parse(x?.checkedAt)||0))||null;
 return {...result,mode:'partitioned',day,partial:true,lastManifestRead:result.lastSuccess,lastSuccess,
  sources:sources.map(s=>({...s,archiveCheck:checks[s.id]||null,status:checks[s.id]?'archivio periodico acquisito':'consultazione manuale'}))};
}
