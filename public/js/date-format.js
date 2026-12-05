// Le date civili non attraversano conversioni di fuso; gli istanti sono mostrati in Europe/Rome.
export function formatCivilDate(value,{short=false}={}) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '—';
  const date=new Date(value+'T12:00:00Z');
  if(!Number.isFinite(date.valueOf())||date.toISOString().slice(0,10)!==value)return '—';
  return value.slice(8,10)+'/'+value.slice(5,7)+(short?'':'/'+value.slice(0,4));
}
const instantFormatter=new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function formatInstant(value,{shortDate=false,withTime=true}={}) {
  if(value==null||value==='')return '—';
  // SQLite salva gli istanti UTC senza suffisso; non interpretarli nel fuso del dispositivo.
  const normalized=typeof value==='string'&&/^\d{4}-\d{2}-\d{2} /.test(value)?value.replace(' ','T')+'Z':value;
  const date=new Date(normalized);if(!Number.isFinite(date.valueOf()))return '—';
  const p=Object.fromEntries(instantFormatter.formatToParts(date).map(part=>[part.type,part.value]));
  return p.day+'/'+p.month+(shortDate?'':'/'+p.year)+(withTime?', '+p.hour+':'+p.minute:'');
}
export function formatMonthPeriod(value) {
  if(formatCivilDate(value)==='—')return '—';
  const date=new Date(value+'T12:00:00Z');
  const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0));
  return '01/'+value.slice(5,7)+' – '+formatCivilDate(last.toISOString().slice(0,10));
}

// Italian month names are lowercase in running text and selectors; an independent
// heading starts with a capital. Civil dates retain UTC calendar semantics.
const monthNameFormatter=new Intl.DateTimeFormat('it-IT',{month:'long',year:'numeric',timeZone:'UTC'});
export function formatMonthName(value,{heading=false}={}) {
  if(formatCivilDate(value)==='—')return '—';
  const text=monthNameFormatter.format(new Date(value+'T12:00:00Z')).toLocaleLowerCase('it-IT');
  return heading?text.replace(/^./u,initial=>initial.toLocaleUpperCase('it-IT')):text;
}
