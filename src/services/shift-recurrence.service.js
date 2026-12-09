import {isPendingAssignment} from '../../public/js/shift-assignment.js';
// Shared, bounded date projection: no writes or payroll calculations.
import {addDays,minutes} from './shift-math.js';
import {shiftTemplate} from './shift-catalog.service.js';
export function* ruleDates(rule,from,to){
 if(!Number.isInteger(rule.interval_days)||rule.interval_days<1||rule.interval_days>366)return;
 const ms=date=>Date.parse(date+'T12:00:00Z');
 const count=Math.max(0,Math.ceil((ms(from)-ms(rule.start_date))/(rule.interval_days*86400000)));
 for(let date=addDays(rule.start_date,count*rule.interval_days);date<=to&&(!rule.until_date||date<=rule.until_date);date=addDays(date,rule.interval_days))yield date;
}
export function fromCatalog(shift,date){
 if(isPendingAssignment(shift))return {...shift,shift_date:date};
 const template=shiftTemplate(shift.code,date);if(!template)return null;
 if(shift.kind!=='work')return {...shift,shift_date:date};
 return {...shift,shift_date:date,start_time:template.inizio,end_time:template.fine,paid_minutes:minutes(template.ore_retribuite)};
}
export function projectRule(rule,date,template=JSON.parse(rule.template_json)){
 return rule.follow_catalog&&template.kind==='work'?fromCatalog(template,date):{...template,shift_date:date};
}
