// Validazione dei CSV in lettura (nessuna scrittura sul database o prospetti).
// Eseguita automaticamente da GitHub Actions alla pubblicazione.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { shiftCatalog,shiftTripLinks,shiftCatalogWarnings,periodStart,periodEnd } from '../src/services/shift-catalog.service.js';
import { readOfficialVacationCatalog } from '../src/services/vacation-periods.service.js';
import { allowanceRules } from '../src/services/shift-allowances.service.js';

const start=row=>periodStart(row),end=row=>periodEnd(row);
function dayAfter(day) {
  if(day==='9999-12-31')return null;
  const d=new Date(day+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()+1);
  return d.toISOString().slice(0,10);
}
export function coveredByCatalog(link,catalog) {
  const related=catalog.filter(row=>row.codice===link.codice &&
    start(row)<=end(link) && start(link)<=end(row)).sort((a,b)=>start(a).localeCompare(start(b)));
  let required=start(link);
  for(const row of related){
    if(start(row)>required)return false; // buco di copertura
    if(end(row)>=end(link))return true;
    const following=dayAfter(end(row));
    if(!following)return true;
    if(following>required)required=following;
  }
  return false;
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const problems=[...shiftCatalogWarnings],seen=new Set();
  try{const periods=readOfficialVacationCatalog();console.log(`Periodi ferie aziendali: ${periods.length} (catalogo vuoto = scambi ferie disabilitati).`);}catch(e){problems.push('Catalogo ferie: '+e.message);}
  for(const link of shiftTripLinks) {
    const key=[link.codice,link.trip_id,link.da_ora,link.a_ora,link.valido_dal,link.valido_al].join('|');
    const label=link._csv || `${link.codice}/${link.trip_id}`;
    if(seen.has(key))problems.push(`${label} — associazione GTFS duplicata: ${link.codice}/${link.trip_id}`);
    seen.add(key);
    if(!coveredByCatalog(link,shiftCatalog))
      problems.push(`${label} — ${link.codice} non ha turni validi per tutto il periodo della corsa ${link.trip_id}`);
  }
  console.log(`Controllo CSV: ${shiftCatalog.length} turni, ${shiftTripLinks.length} tratti GTFS, ${allowanceRules.length} regole indennita. Problemi: ${problems.length}.`);
  for(const problem of problems)console.error('ERRORE: '+problem);
  if(problems.length)process.exitCode=1;
}
