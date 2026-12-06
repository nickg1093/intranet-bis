// Presentation only: the server has already resolved and clipped the bands.
export const bandClock=n=>Number.isFinite(n)?String(Math.floor(n/3600)).padStart(2,'0')+':'+String(Math.floor(n%3600/60)).padStart(2,'0')+(n%60?':'+String(n%60).padStart(2,'0'):''):'—';
const seconds=value=>typeof value==='number'?value:typeof value==='string'&&/^\d{1,3}:\d{2}(?::\d{2})?$/.test(value)?value.split(':').reduce((n,x,i)=>n+Number(x)*[3600,60,1][i],0):NaN;
export const bandName=b=>!b?'Barca non assegnata':b.verified===false?'Da verificare':b.nome||'Barca non assegnata';
export function boatAt(bands,time,{arrival=false}={}){
 let at=seconds(time);
 if(arrival&&at===bands?.at(-1)?.to)at--;
 return bandName((bands||[]).find(b=>b.from<=at&&at<b.to));
}
export function boatSummary(bands,from=null,to=null){
 const a=from==null?-Infinity:seconds(from),z=to==null?Infinity:seconds(to);
 const scoped=(bands||[]).filter(b=>b.from<z&&b.to>a);
 if(!scoped.length)return 'Barca non assegnata';
 if(scoped.length===1)return bandName(scoped[0]);
 return scoped.map(b=>bandName(b)+' '+bandClock(Math.max(b.from,a))+'–'+bandClock(Math.min(b.to,z))+(b.stop_name&&seconds(b.anchor_time)===Math.max(b.from,a)?' ('+b.stop_name+')':'')).join(' · ');
}

// Marker presentation uses exactly the trip bands and its simulated service time.
export function markerBoatName(bands,time){const name=boatAt(bands,time,{arrival:true});return name==='Barca non assegnata'?'Non assegnata':name;}
