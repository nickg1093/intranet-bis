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
const searchText=r=>{
 const a=analysisOf(r);
 return normalize([displayNumber(r),r.number,r.description,r.relevance,r.source,r.luogo,r.ambito,r.published,r.declaredStart,r.declaredEnd,...zonesOf(r),...(a.evidence||[]).map(e=>e.text),...(a.references||[]).map(e=>e.number+' '+e.text),...(a.hours||[]).map(e=>e.start+' '+e.end+' '+e.text)].join(' '));
};
const order={today:0,future:1,unknown:2,past:3};
const publishedKey=r=>/^\d{2}\/\d{2}\/\d{4}$/.test(r.published||'')?r.published.split('/').reverse().join('-'):'';
export function selectRecords(records,{source='all',period='all',zone='all',query='',sort='priority',day=localDay()}={}){
 const words=normalize(query).split(/\s+/).filter(Boolean).slice(0,20);
 return records.filter(r=>{
  if(source!=='all'&&r.source!==source)return false;
  if(period!=='all'&&declaredGroup(r,day)!==period)return false;
  if(zone!=='all'&&(zone==='unknown'?zonesOf(r).length!==0:!zonesOf(r).includes(zone)))return false;
  const hay=words.length?searchText(r):'';
  return words.every(w=>hay.includes(w));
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
