/** Date civili a mezzogiorno UTC: nessuno slittamento durante l’ora legale. */
export function repeatExamples(start, interval, until, limit=4) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start) || !Number.isInteger(interval) || interval<1 || interval>366)return [];
  const day=new Date(`${start}T12:00:00Z`);if(!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10)!==start)return [];
  const dates=[];
  for(let i=0;i<Math.min(limit,6);i++) { const date=day.toISOString().slice(0,10);if(until && date>until)break;dates.push(date);day.setUTCDate(day.getUTCDate()+interval); }
  return dates;
}
