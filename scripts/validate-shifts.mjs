// Validazione dei CSV in lettura (nessuna scrittura sul database o prospetti).
// Eseguita automaticamente da GitHub Actions alla pubblicazione.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { shiftCatalog,shiftTripLinks,shiftCatalogWarnings,periodStart,periodEnd } from '../src/services/shift-catalog.service.js';
import { readOfficialVacationCatalog } from '../src/services/vacation-periods.service.js';
import { allowanceRules } from '../src/services/shift-allowances.service.js';

import {coveredByCatalog} from '../src/services/catalog-package.js';
export {coveredByCatalog};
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
