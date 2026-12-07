// Le date sono sempre civili. own_date è il lavoro ceduto, other_date è il lavoro ricevuto:
// in due giornate quest'ultima è il riposo personale da spostare. Il contratto API non cambia.
export const isRest=o=>o?.kind==='rest'||o?.kind==='comp_rest';
export const isWork=o=>o?.kind==='work';
export const restCode=o=>o?.kind==='comp_rest'?'RC':o?.kind==='rest'?'R':'';
export function dateMode(ownDate,otherDate,ownKind){
 return ownKind==='rest'||ownKind==='comp_rest'||(ownDate&&otherDate&&ownDate!==otherDate)?'two':'same';
}
export function dateCandidates(own,peerAt,pairs,index){
 const reserved=new Set(pairs.flatMap((p,i)=>i===index?[]:[p.own_date,p.other_date]).filter(Boolean));
 const allowed=o=>!reserved.has(o.from);
 // Assenza di condivisione non è un riposo verificato; la validazione resta al server.
 const result={same:[],incoming:[],outgoing:[]};
 for(const row of own){if(!allowed(row))continue;const peer=peerAt(row.from);if(isWork(row)){if(!peer||isWork(peer))result.same.push(row);if(!peer||isRest(peer))result.outgoing.push(row);}else if(isRest(row)&&(!peer||isWork(peer)))result.incoming.push(row);}
 return result;
}
export function setPairDate(pair,mode,key,value,candidates){
 const next={...pair,mode};let cleared=false;
 if(mode==='same'){next.own_date=value;next.other_date=value;}
 else{
  next[key]=value;
  const other=key==='other_date'?'own_date':'other_date';
  const options=other==='own_date'?candidates.outgoing:candidates.incoming;
  if(next[other]&&(next[other]===value||!options.some(o=>o.from===next[other]))){next[other]='';cleared=true;}
 }
 return {pair:next,cleared};
}
export function exchangePayload(pairs){return pairs.map(({own_date,other_date})=>({own_date,other_date}));}
