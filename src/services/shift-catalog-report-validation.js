import {minutes,validDate} from './shift-math.js';
import {catalogFields,periodsOverlap} from './shift-catalog.service.js';
const error=message=>{throw Object.assign(new Error(message),{status:400});};
export function normalizeCatalogReport(input,{approval=false}={}){
 if(!input||typeof input!=='object'||Array.isArray(input))error('Dati del turno non validi.');
 const row={};
 for(const key of catalogFields){
  if(key==='fonte'){row[key]='Contributo verificato da amministratore';continue;}
  const value=input[key]??'';
  if(typeof value!=='string'||value.length>120||/[;\r\n"\x00-\x1f]/.test(value)||/^[\s]*[=+@-]/.test(value))error('Controlla il campo '+key+'.');
  row[key]=value.trim();
 }
 row.codice=row.codice.toUpperCase();
 if(!/^[A-Z0-9]{1,32}$/.test(row.codice)||!row.linea)error('Indica codice e linea.');
 const a=minutes(row.inizio),b=minutes(row.fine),p=minutes(row.ore_retribuite);
 if(a===null||b===null||p===null||a===b||p>(b-a+1440)%1440)error('Controlla inizio, fine e ore retribuite.');
 if((row.valido_dal&&!validDate(row.valido_dal))||(row.valido_al&&!validDate(row.valido_al))||(row.valido_dal&&row.valido_al&&row.valido_dal>row.valido_al))error('Controlla le date di validità.');
 if(approval&&(!row.valido_dal||!row.valido_al))error('Per approvare indica entrambe le date di validità.');
 return row;
}
export function catalogConflict(row,catalog){return catalog.some(x=>x.codice===row.codice&&periodsOverlap(x,row));}
export function catalogCsv(rows){return [catalogFields.join(';'),...rows.map(row=>catalogFields.map(k=>row[k]||'').join(';'))].join('\r\n')+'\r\n';}
