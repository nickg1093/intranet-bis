// Temporal and cross-reference evidence, never automatic legal status.
const normalize=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const clock=(h,m)=>Number(h)<=23&&Number(m)<=59?String(h).padStart(2,'0')+':'+m:null;
const TIME='(\\d{1,2})\\s*[:.]\\s*(\\d{2})';
const HOURS=new RegExp('\\b(?:dalle|dalla ore|da ore)\\s*(?:ore\\s*)?'+TIME+'\\s*(?:alle|fino alle)\\s*(?:ore\\s*)?'+TIME,'gi');
const ACTION=/\b(prorog\w*|revoc\w*|abrog\w*|sostitu\w*|modific\w*|rettific\w*|sospend\w*|sospension\w*)\b/i;
const REF=/\bordinanz[ae]\s*(?:(?:dirigenzial[ei]|precedent[ei])\s*)?(?:n(?:r)?[.°º]?\s*)?(\d{1,5})\s*[/.-]\s*(\d{4})\b/gi;
export function temporalEvidence({title='',pages=[]}={}){
 const entries=[{page:null,text:String(title).slice(0,1500)},...pages.slice(0,100).map((text,i)=>({page:i+1,text:String(text).slice(0,30000)}))];
 const hours=[],references=[];
 const seen=new Set();
 for(const entry of entries){
  // Analyze nearby text, not the entire document as one operative clause.
  for(const segment of entry.text.split(/\n\s*\n|(?=\n\s*art\.?\s*\d)/i)){
   const clean=segment.replace(/\s+/g,' ').trim(),n=normalize(clean);
   for(const m of n.matchAll(HOURS)){
    const start=clock(m[1],m[2]),end=clock(m[3],m[4]);
    if(!start||!end||start===end||hours.length>=20)continue;
    const key=[entry.page,start,end].join('|');if(seen.has('h'+key))continue;seen.add('h'+key);
    hours.push({page:entry.page,start,end,overnight:end<start,text:clean.slice(Math.max(0,m.index-150),m.index+m[0].length+150)});
   }
   for(const m of n.matchAll(REF)){
    const before=n.slice(Math.max(0,m.index-100),m.index),after=n.slice(m.index+m[0].length,m.index+m[0].length+100);
    const action=ACTION.exec(before)||ACTION.exec(after);
    if(!action||references.length>=30)continue;
    const number=m[1]+'/'+m[2],key=[entry.page,number,action[1]].join('|');
    if(seen.has('r'+key))continue;seen.add('r'+key);
    references.push({page:entry.page,number,action:action[1],text:clean.slice(Math.max(0,m.index-140),m.index+m[0].length+140)});
   }
  }
 }
 return {hours,references};
}
