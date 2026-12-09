import {isPendingAssignment,isUnassignedCode} from '../../public/js/shift-assignment.js';
// Catalogo indennita' versionato nel codice, senza dati personali.
import { validDate, sumTotals } from './shift-math.js';
import {bootstrapCsvPackage,shiftTemplate } from './shift-catalog.service.js';
import { allowanceDefinitions, calculateAllowances } from '../../public/js/shift-allowances.js';
import {parseAllowanceRules} from './allowance-package.js';
export const allowanceRules=[];
export const allowanceItems=[];
export const allowanceIds=new Set();
const extraKeys=[];
export function installAllowanceRules(rules){
 const items=allowanceDefinitions(rules);allowanceRules.splice(0,allowanceRules.length,...rules);allowanceItems.splice(0,allowanceItems.length,...items);allowanceIds.clear();for(const x of items)allowanceIds.add(x.id);extraKeys.splice(0,extraKeys.length,...allowanceIds);
}
installAllowanceRules(parseAllowanceRules(bootstrapCsvPackage.files['shift-allowances.csv']));
export function suggestedAllowances({code,date,qualification,paidMinutes,template}) {
  if(isUnassignedCode(code)&&paidMinutes==null)return Object.fromEntries(extraKeys.map(key=>[key,0]));
  return calculateAllowances(allowanceRules,{
    linea:template?.linea||'*',codice:code,qualifica:qualification,date,paidMinutes
  });
}

// Single source for the calendar and swap editor. Private values stay in the calendar.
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
  if(isPendingAssignment(shift))return {...shift,extras_json:JSON.stringify(Object.fromEntries(extraKeys.map(key=>[key,0])))};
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
  for (const key of extraKeys) totals[key] = new Set(items.filter(item=>!isPendingAssignment(item)&&(item.extras||JSON.parse(item.extras_json||'{}'))[key]).map(item=>item.shift_date)).size;
  return totals;
}

