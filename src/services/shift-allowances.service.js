// Catalogo indennita' versionato nel codice, senza dati personali.
import { readFileSync } from 'node:fs';
import { validDate, sumTotals } from './shift-math.js';
import { shiftTemplate } from './shift-catalog.service.js';
import { allowanceDefinitions, calculateAllowances } from '../../public/js/shift-allowances.js';
const fields=['id','etichetta','linea','codice','qualifica','min_ore_retribuite','automatico','valido_dal','valido_al','fonte'];
const normalizeDate=(value,line)=>{
  if(!value)return '';
  const italian=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  const date=italian ? `${italian[3]}-${italian[2]}-${italian[1]}` : value;
  if(!validDate(date))throw Error(`resources/shift-allowances.csv:${line} — data non valida: ${value}`);
  return date;
};
const source=readFileSync(new URL('../../resources/shift-allowances.csv',import.meta.url),'utf8')
  .replace(/^\uFEFF/,'').trim().split(/\r?\n/);
if (source[0]!==fields.join(';')) throw Error('Intestazione shift-allowances.csv non valida');
export const allowanceRules=source.slice(1).map((raw,index)=>({raw,index:index+2})).filter(x=>x.raw.trim()&&!x.raw.startsWith('#')).map(({raw,index})=>{
  const parts=raw.split(';');
  if (parts.length!==fields.length) throw Error('shift-allowances.csv: colonne errate alla riga '+index);
  const row=Object.fromEntries(fields.map((name,i)=>[name,parts[i].trim()]));
  row.valido_dal=normalizeDate(row.valido_dal,index);
  row.valido_al=normalizeDate(row.valido_al,index);
  if (!/^[a-z][a-z0-9_]{0,31}$/.test(row.id) || ['__auto','meal'].includes(row.id) ||
    !row.etichetta || row.etichetta.length>80 || !row.linea || !row.codice || !row.fonte ||
    !['*','captain','sailor','inspector'].includes(row.qualifica) ||
    !/^\d{1,4}$/.test(row.min_ore_retribuite) || Number(row.min_ore_retribuite)>1440 ||
    !['0','1'].includes(row.automatico) || (row.valido_dal && !validDate(row.valido_dal)) ||
    (row.valido_al && !validDate(row.valido_al)) ||
    (row.valido_dal && row.valido_al && row.valido_dal>row.valido_al)) throw Error('resources/shift-allowances.csv:'+index+' — regola indennita non valida');
  return row;
});
for(let i=0;i<allowanceRules.length;i++) for(let j=0;j<i;j++){
  const a=allowanceRules[i],b=allowanceRules[j];
  if(a.id===b.id && a.etichetta!==b.etichetta) throw Error('Etichetta discordante: '+a.id);
  if(a.id===b.id && a.linea.toLowerCase()===b.linea.toLowerCase() &&
      a.codice.toUpperCase()===b.codice.toUpperCase() && a.qualifica===b.qualifica &&
      (!a.valido_dal || !b.valido_al || a.valido_dal<=b.valido_al) &&
      (!b.valido_dal || !a.valido_al || b.valido_dal<=a.valido_al))
    throw Error('Regole indennita sovrapposte: '+a.id);
}
export const allowanceItems=allowanceDefinitions(allowanceRules);
export const allowanceIds=new Set(allowanceItems.map(x=>x.id));
export function suggestedAllowances({code,date,qualification,paidMinutes,template}) {
  return calculateAllowances(allowanceRules,{
    linea:template?.linea||'*',codice:code,qualifica:qualification,date,paidMinutes
  });
}

// Single source for the calendar and swap editor. Private values stay in the calendar.
const extraKeys = [...allowanceIds];
export function extrasOf(body) {
  if(body.kind && !['work','missed_rest'].includes(body.kind))body={};
  if (body.extras_auto != null && typeof body.extras_auto !== 'boolean') return null;
  const supplied=body.extras;
  if (supplied != null && (typeof supplied!=='object' || Array.isArray(supplied) ||
      Object.keys(supplied).some(key=>!allowanceIds.has(key)))) return null;
  const extras=Object.fromEntries(extraKeys.map(key=>[key,Number(supplied?.[key]??0)]));
  return Object.values(extras).every(value=>Number.isSafeInteger(value)&&(value===0||value===1))?extras:null;
}

export function automaticExtras(shift,user,supplied=null,mode=null) {
  if (!shift || shift.kind !== 'work') return shift;
  const previous=JSON.parse(shift.extras_json);
  const automatic=mode===true || (mode==null && (supplied == null || previous.__auto===1));
  if(automatic) {
    const flags=suggestedAllowances({code:shift.code,date:shift.shift_date,
      qualification:user.professional_role,paidMinutes:shift.paid_minutes,
      template:shiftTemplate(shift.code,shift.shift_date)});
    return {...shift,extras_json:JSON.stringify({...flags,__auto:1})};
  }
  const flags=Object.fromEntries(extraKeys.map(key=>[key,Number(supplied?.[key]??previous[key]??0)]));
  return {...shift,extras_json:JSON.stringify({...flags,__auto:0})};
}

export function totalsWithAllowances(items) {
  const totals = sumTotals(items);
  for (const key of extraKeys) totals[key] = new Set(items.filter(item=>(item.extras||JSON.parse(item.extras_json||'{}'))[key]).map(item=>item.shift_date)).size;
  return totals;
}

