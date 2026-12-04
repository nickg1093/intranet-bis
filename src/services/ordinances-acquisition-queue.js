// Bound acquisition cost and favor coverage over repeatedly refreshing indexed PDFs.
// 'known' is an archive-derived map, not a claim that the current index is complete.
const time=v=>{const n=Date.parse(v||'');return Number.isFinite(n)?n:0};
export function buildAcquisitionKnowledge(records,source){
 const known={};
 for(const r of records||[]){
  if(r.source!==source||typeof r.id!=='string')continue;
  const key=source==='comune'?r.id.slice(7):r.id;
  const next={status:r.textStatus||'testo non acquisito',attempt:r.textAttemptAt||r.textCheckedAt||r.detailCheckedAt||'',textCheckedAt:r.textCheckedAt||'',title:r.description||r.title||'',url:r.url||'',sha256:r.sha256||null,textPages:r.textPages||[]};
  const old=known[key];if(!old||time(next.attempt)>time(old.attempt)||(time(next.attempt)===time(old.attempt)&&next.status==='testo indicizzato'))known[key]=next;
 }
 return known;
}
export function rankAcquisition(items,known={},key=x=>x.id,now=Date.now()){
 const rank=item=>{
  const raw=known[key(item)];
  const k=typeof raw==='string'?{attempt:raw}:raw||{};
  const changed=!!(k.url&&item.url&&k.url!==item.url)||!!(k.title&&(item.description||item.title)&&k.title!==(item.description||item.title));
  if(changed||!time(k.attempt))return [0,0];
  const age=Math.max(0,now-time(k.attempt));
  if(k.status!=='testo indicizzato')return [age>=6*3600000?1:3,time(k.attempt)];
  return [age>=7*86400000?2:4,time(k.attempt)];
 };
 return [...items].map((item,i)=>({item,i,r:rank(item)})).sort((a,b)=>a.r[0]-b.r[0]||a.r[1]-b.r[1]||a.i-b.i).map(x=>x.item);
}
export function dueAcquisition(items,known={},key=x=>x.id,now=Date.now()){
 return rankAcquisition(items,known,key,now).filter(item=>{
  const raw=known[key(item)],k=typeof raw==='string'?{attempt:raw}:raw||{};
  if(k.url&&item.url&&k.url!==item.url||k.title&&(item.description||item.title)&&k.title!==(item.description||item.title))return true;
  const t=time(k.attempt);return !t||now-t>=(k.status==='testo indicizzato'?7*86400000:6*3600000);
 });
}

export function acquisitionCandidates(current,prior,source){
 const records=new Map(current.map(r=>[r.id,r]));
 const ordered=[...(prior||[])].sort((a,b)=>time(b.lastSeen)-time(a.lastSeen)||time(b.textCheckedAt)-time(a.textCheckedAt));
 for(const r of ordered){
  if(r.source!==source||records.has(r.id)||!r.number||!r.lastSeen)continue;
  try{
   const u=new URL(r.url);
   if(u.protocol!=='https:'||u.username||u.password||u.port)continue;
   if(source==='comune'&&(!/^comune:\d+$/.test(r.id)||u.origin!=='https://www.comune.venezia.it'||u.pathname!=='/it/content/ordinanza'||u.searchParams.get('idPratica')!==r.id.slice(7)||[...u.searchParams.keys()].length!==1))continue;
   if(source==='capitaneria'&&(u.origin!=='https://www.guardiacostiera.gov.it'||r.attachmentStatus!=='collegamento ufficiale al documento'||!/^\/portale\/documents\/49535\//.test(u.pathname)))continue;
   if(!['comune','capitaneria'].includes(source))continue;
   records.set(r.id,{id:r.id,source,number:r.number,title:r.description,description:r.description,url:r.url,published:r.published,ambito:r.ambito,luogo:r.luogo,attachmentStatus:r.attachmentStatus,archiveOnly:true});
  }catch{}
 }
 return [...records.values()];
}
