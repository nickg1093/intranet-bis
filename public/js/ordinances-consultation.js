import {declaredGroup,localDay} from './ordinances-periods.js';
export const normalize=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('it').replace(/[’‘]/g,"'").trim();
export const analysisOf=r=>r.analysis||r.previousAnalysis||{};
const unique=values=>[...new Set(values.filter(x=>typeof x==='string'&&x.trim()))];
export const zonesOf=r=>unique([...(r.indexZones||[]),...(analysisOf(r).zones||[])]);
const collator=new Intl.Collator('it',{numeric:true,sensitivity:'base'});
export function availableZones(records){return unique(records.flatMap(zonesOf)).sort(collator.compare)}
export function displayNumber(r){
 const n=String(r.number??'');
 return r.source==='comune'&&/^\d+$/.test(n)&&/^\d{2}\/\d{2}\/\d{4}$/.test(r.published||'')?n+'/'+r.published.slice(-4):n;
}
export function queryTerms(query){
 return normalize(query).split(/[\s,;]+/).filter(Boolean).slice(0,20);
}
const searchable=s=>normalize(s).replace(/\b([a-z])\.\s*(?=[a-z]\.)/g,'$1').replace(/\b(a)\s+c\s+t\s+v\b/g,'actv').replace(/\bali\s+laguna\b/g,'alilaguna');
export function textMatches(r,query){
 const words=queryTerms(query),pages=r.textPages?.length?r.textPages:r.previousTextPages||[];
 if(!words.length)return [];
 const results=[];
 for(const p of pages){
  const n=searchable(p.text);const hit=words.find(w=>n.includes(searchable(w)));
  if(!hit)continue;
  const i=n.indexOf(searchable(hit));
  results.push({page:p.page,attachment:p.attachment,method:p.method,text:p.text.slice(Math.max(0,i-90),i+170),previous:!r.textPages?.length});
  if(results.length>=5)break;
 }
 return results;
}
export function searchCoverage(records){
 return {indexed:records.filter(r=>r.textStatus==='testo indicizzato').length,partial:records.filter(r=>r.textStatus==='testo parziale o scansione'||r.previousTextPages?.length).length,total:records.length};
}
const searchText=r=>{
 const a=analysisOf(r);
 return searchable([...(r.textPages?.length?r.textPages:r.previousTextPages||[]).map(p=>p.text),displayNumber(r),r.number,r.description,r.relevance,r.source,r.luogo,r.ambito,r.published,r.declaredStart,r.declaredEnd,...zonesOf(r),...(a.evidence||[]).map(e=>e.text),...(a.references||[]).map(e=>e.number+' '+e.text),...(a.hours||[]).map(e=>e.start+' '+e.end+' '+e.text)].join(' '));
};
const order={today:0,future:1,unknown:2,past:3};
const publishedKey=r=>/^\d{2}\/\d{2}\/\d{4}$/.test(r.published||'')?r.published.split('/').reverse().join('-'):'';
export function selectRecords(records,{source='all',period='all',zone='all',query='',sort='priority',day=localDay()}={}){
 const groups=String(query??'').split(/[,;]|\s+OR\s+/i).slice(0,10).map(q=>queryTerms(q).map(searchable)).filter(g=>g.length);
 return records.filter(r=>{
  if(source!=='all'&&r.source!==source)return false;
  if(period!=='all'&&declaredGroup(r,day)!==period)return false;
  if(zone!=='all'&&(zone==='unknown'?zonesOf(r).length!==0:!zonesOf(r).includes(zone)))return false;
  const hay=groups.length?searchText(r):'';
  return !groups.length||groups.some(words=>words.every(w=>hay.includes(w)));
 }).sort((a,b)=>{
  const date=publishedKey(b).localeCompare(publishedKey(a));
  const stable=collator.compare(a.source,b.source)||collator.compare(b.number,a.number)||collator.compare(a.id,b.id);
  if(sort==='number')return stable;
  if(sort==='published')return date||stable;
  return order[declaredGroup(a,day)]-order[declaredGroup(b,day)]||Number(!!a.archived)-Number(!!b.archived)||date||stable;
 });
}
export function resultCounts(records,day=localDay()){
 const counts={all:records.length,today:0,future:0,past:0,unknown:0};
 for(const r of records)counts[declaredGroup(r,day)]++;
 return counts;
}

// Resolve citations only against a unique number/year in the same issuing authority.
// A textual reference is never proof of a revocation, extension or legal effect.
export function relatedOrdinances(records){
 const index=new Map(),result=new Map();
 const key=(source,number)=>{
  const m=/^0*(\d{1,5})\/(\d{4})$/.exec(String(number||'').trim());
  return m?source+':'+Number(m[1])+'/'+m[2]:null;
 };
 for(const r of records){
  const k=key(r.source,displayNumber(r));if(!k)continue;
  const list=index.get(k)||[];list.push(r);index.set(k,list);
 }
 const get=id=>{if(!result.has(id))result.set(id,{incoming:[],outgoing:[]});return result.get(id)};
 for(const r of records){
  const seen=new Set();
  for(const ref of analysisOf(r).references||[]){
   const k=key(r.source,ref.number),targets=k?index.get(k):null;
   if(targets?.length!==1)continue;
   const target=targets[0],sourceDate=publishedKey(r),targetDate=publishedKey(target);
   if(target.id===r.id||sourceDate&&targetDate&&sourceDate<targetDate)continue;
   const action=String(ref.action||'').toLowerCase();
   if(!/^(?:prorog|revoc|abrog|sostitu|modific|rettific|sospend|sospension)/.test(action))continue;
   const pair=target.id+'|'+action;if(seen.has(pair))continue;seen.add(pair);
   get(r.id).outgoing.push({record:target,ref,previous:!r.analysis&&!!r.previousAnalysis});
   get(target.id).incoming.push({record:r,ref,previous:!r.analysis&&!!r.previousAnalysis});
  }
 }
 for(const v of result.values()){
  for(const list of [v.incoming,v.outgoing])list.sort((a,b)=>publishedKey(b.record).localeCompare(publishedKey(a.record))||collator.compare(displayNumber(b.record),displayNumber(a.record)));
 }
 return result;
}
