// Temporal evidence from the operative part of an ordinance. No guessed year or duration.
const months=['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const dayPrefix='(?:giorno\\s+)?(?:(?:lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)\\s+)?';
const d='(\\d{1,2})(?:\\s*[/.-]\\s*|\\s+)('+months.join('|')+'|\\d{1,2})(?:\\s*[/.-]\\s*|\\s+)(\\d{4})';
const toDate=(dd,mm,yy)=>{
 const year=+yy,month=months.includes(mm)?months.indexOf(mm)+1:+mm,day=+dd;
 if(year<1900||year>2100||month<1||month>12||day<1||day>31)return null;
 const n=new Date(Date.UTC(year,month-1,day));return n.getUTCDate()===day&&n.getUTCMonth()===month-1?n.toISOString().slice(0,10):null;
};
const between='(?:\\s*(?:,|alle ore\\s+\\d{1,2}[:.]\\d{2}|compreso|incluso|e))*\\s*';
export function extractValidity({title='',pages=[]}={}){
 const evidence=[],seen=new Set(),starts=[];let operative=false;
 const blocks=[{page:null,text:title},...pages.flatMap((p,i)=>String(p).split(/\n\s*\n|(?=\n\s*(?:art(?:icolo)?\.?\s*\d|ordina(?:no)?\b|dispone\b|rende noto\b|vist[oaie]\b|considerato\b|richiamat[oa]\b|premesso\b))/i).map(text=>({page:i+1,text})))];
 for(const b of blocks){
  const n=norm(b.text);if(!n)continue;
  if(/^(?:vist[oaie]|considerato|richiamat[oa]|premesso|ritenuto|preso atto)\b/.test(n)){operative=false;continue}
  if(/\b(?:ordina(?:no)?|dispone|rende noto|art(?:icolo)?\.?\s*(?:\d|unico))\b/.test(n))operative=true;
  const action=/\b(?:interdizion\w*|interdett\w*|vietat\w*|diviet\w*|limitazion\w*|sospension\w*|validita|vigore|prorog\w*|lavor\w*|transit\w*|circolazion\w*|navigazion\w*|manifestazion\w*)\b/.test(n);
  const confidence=b.page===null?'titolo':operative||action?'disposizione':'citazione';
  const ranges=[];
  const add=(start,end,match,kind)=>{
   if(!start||!end||start>end)return;
   const key=start+'/'+end+'/'+confidence;if(seen.has(key)||evidence.length>=40)return;seen.add(key);
   evidence.push({start,end,page:b.page,kind,confidence,text:n.slice(Math.max(0,match.index-65),Math.min(n.length,match.index+match[0].length+85))});
  };
  const fullRange=new RegExp('\\b(?:dal|dalla data del|a decorrere dal|da)\\s+'+dayPrefix+d+between+'(?:al|fino al|sino al|a)\\s+'+dayPrefix+d,'g');
  for(const m of n.matchAll(fullRange)){add(toDate(m[1],m[2],m[3]),toDate(m[4],m[5],m[6]),m,'intervallo');ranges.push([m.index,m.index+m[0].length]);}
  const shared=new RegExp('\\b(?:dal|da)\\s+'+dayPrefix+'(\\d{1,2})\\s+(?:al|a)\\s+'+dayPrefix+d,'g');
  for(const m of n.matchAll(shared)){add(toDate(m[1],m[3],m[4]),toDate(m[2],m[3],m[4]),m,'intervallo stesso mese');ranges.push([m.index,m.index+m[0].length]);}
  // Common Italian abbreviated ranges with an explicit shared year.
  const shortDate='(\\d{1,2})(?:\\s*[/.-]\\s*|\\s+)('+months.join('|')+'|\\d{1,2})';
  const sharedYear=new RegExp('\\b(?:dal|da)\\s+'+dayPrefix+shortDate+'\\s+(?:al|a|fino al)\\s+'+dayPrefix+d,'g');
  for(const m of n.matchAll(sharedYear)){add(toDate(m[1],m[2],m[5]),toDate(m[3],m[4],m[5]),m,'intervallo anno condiviso');ranges.push([m.index,m.index+m[0].length]);}
  const timedRange=new RegExp('\\bdalle\\s+ore\\s+\\d{1,2}[:.]\\d{2}\\s+del\\s+'+dayPrefix+d+'\\s+(?:e\\s+)?(?:alle|fino alle)\\s+ore\\s+\\d{1,2}[:.]\\d{2}\\s+del\\s+'+dayPrefix+d,'g');
  for(const m of n.matchAll(timedRange)){add(toDate(m[1],m[2],m[3]),toDate(m[4],m[5],m[6]),m,'intervallo orario e data');ranges.push([m.index,m.index+m[0].length]);}
  // Common actual Coast Guard formula: "RENDE NOTO ... il 14-15 settembre 2026".
  if(b.page!==null&&operative){
   const compact=new RegExp('\\b(?:il|nei giorni|nelle giornate del)\\s+(\\d{1,2})\\s*[-–—]\\s*'+d,'g');
   for(const m of n.matchAll(compact)){add(toDate(m[1],m[3],m[4]),toDate(m[2],m[3],m[4]),m,'intervallo giorni');ranges.push([m.index,m.index+m[0].length]);}
   const commencement=new RegExp('\\b(?:a decorrere|entra in vigore|acquista efficacia)\\s+(?:dalle ore\\s+\\d{1,2}[:.]\\d{2}\\s+del|dal|dalla data del|il)\\s+'+dayPrefix+d,'g');
   for(const m of n.matchAll(commencement)){
    if(ranges.some(([a,z])=>m.index>=a&&m.index<z))continue;
    const start=toDate(m[1],m[2],m[3]);if(!start||starts.some(e=>e.start===start)||starts.length>=10)continue;
    starts.push({start,page:b.page,text:n.slice(Math.max(0,m.index-65),Math.min(n.length,m.index+m[0].length+85))});
   }
  }
  // A single event day is only inferred from a clear day formula in an operative sentence.
  if(confidence!=='citazione'&&action){
   const single=new RegExp('\\b(?:nel giorno|nella giornata del|per il giorno|il giorno|per la giornata del)\\s+'+dayPrefix+d,'g');
   for(const m of n.matchAll(single)){if(ranges.some(([a,z])=>m.index>=a&&m.index<z))continue;const dt=toDate(m[1],m[2],m[3]);add(dt,dt,m,'giornata');}
  }
 }
 const operativePeriods=evidence.filter(e=>e.confidence==='disposizione');
 const selected=operativePeriods.length?operativePeriods:evidence.filter(e=>e.confidence==='titolo');
 const periods=[...new Map(selected.map(e=>[e.start+'/'+e.end,{start:e.start,end:e.end}])).values()];
 const openEnded=blocks.some(b=>b.page!==null&&/\b(?:fino a (?:nuova disposizione|cessat[oa] (?:pericolo|esigenza)|ultimazione dei lavori|revoca)|a tempo indeterminato|fino al ripristino)\b/.test(norm(b.text)));
 return {dateEvidence:evidence,commencementEvidence:starts,operativePeriods:periods,dateStatus:periods.length?(operativePeriods.length?'periodi dal testo operativo':'periodi dal titolo'):starts.length?'decorrenza rilevata; termine non indicato':openEnded?'termine non determinato':'date non riconosciute',openEnded};
}
