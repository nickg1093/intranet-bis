// UI temporal grouping based on declared dates ONLY, not enforceability.
const validDay=s=>{
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
 const n=Date.parse(s+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?s:null;
};
const fromItalian=s=>typeof s==='string'&&/^\d{2}\/\d{2}\/\d{4}$/.test(s)?validDay(s.split('/').reverse().join('-')):null;
export function localDay(now=new Date()){
 const parts=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const get=key=>parts.find(x=>x.type===key)?.value;
 return get('year')+'-'+get('month')+'-'+get('day');
}
export function declaredGroup(record,day=localDay()){
 if(!validDay(day))return 'unknown';
 // Earlier analyses of a URL can refer to an outdated document.
 const previous=record.previousTextStatus==='testo indicizzato'&&record.previousTextPages?.length?record.previousAnalysis:null;
 if(record.previousAnalysis&&!record.analysis&&!previous)return 'unknown';
 const a=record.analysis||previous;
 const intervals=a?.operativePeriods??a?.periods??[];
 const periods=[];
 for(const p of intervals){const start=validDay(p.start),end=validDay(p.end);if(!start||!end||start>end)return 'unknown';periods.push({start,end})}
 const start=fromItalian(record.declaredStart),end=fromItalian(record.declaredEnd);
 if(record.declaredStart||record.declaredEnd){
  if(!start||!end||start>end)return 'unknown';
  if(record.analysis?.operativePeriods!==undefined){if(periods.some(p=>p.start<start||p.end>end))return 'unknown';}
  else if(periods.some(p=>p.start!==start||p.end!==end))return 'unknown';
  periods.push({start,end});
 }
 if(!periods.length)return 'unknown';
 if(periods.some(p=>p.start<=day&&p.end>=day))return 'today';
 if(periods.every(p=>p.start>day))return 'future';
 if(periods.every(p=>p.end<day))return 'past';
 return 'unknown';
}
export const groupLabels={today:'Periodo dichiarato in corso',future:'Periodo dichiarato futuro',past:'Periodo dichiarato trascorso',unknown:'Periodo da verificare'};
