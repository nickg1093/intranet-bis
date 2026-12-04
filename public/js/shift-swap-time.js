// Same wall-clock conditions in browser filters and authoritative matching.
const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const legacyBounds={morning:['','11:59'],afternoon:['12:00','17:59'],evening:['18:00','']};
export function validBounds(w){
 const {start,start_before,end}=w;
 return [start,start_before,end].every(v=>v==null||v===''||typeof v==='string'&&time.test(v))&&!(start&&start_before&&start>start_before)&&!(start&&end&&start>end);
}
export function matchesTime(o,w){
 if(!validBounds(w))return false;
 const [lo,hi]=legacyBounds[w.band]||['',''];
 if(!w.start&&!w.start_before&&!w.end&&!w.band)return true;
 return o.kind==='work'&&time.test(o.start_time)&&time.test(o.end_time)&&(!lo||o.start_time>=lo)&&(!hi||o.start_time<=hi)&&(!w.start||o.start_time>=w.start)&&(!w.start_before||o.start_time<=w.start_before)&&(!w.end||o.end_time>o.start_time&&o.end_time<=w.end);
}
