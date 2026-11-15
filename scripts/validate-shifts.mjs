// Verifica i due CSV prima di pubblicare un nuovo schema dei turni.
import { shiftCatalog, shiftCatalogWarnings, shiftTripLinks, shiftTemplate } from '../src/services/shift-catalog.service.js';

const problems = [...shiftCatalogWarnings.map(value => `Corsa GTFS non riconciliata: ${value}`)];
const keys = new Set();
for (const link of shiftTripLinks) {
  const key = [link.codice, link.trip_id, link.da_ora, link.a_ora, link.valido_dal, link.valido_al].join('|');
  if (keys.has(key)) problems.push(`Associazione duplicata: ${link.codice} / ${link.trip_id}`);
  keys.add(key);
  // Il turno può avere più versioni consecutive, purché ogni giorno della
  // validità dell'associazione abbia una scheda con la stessa linea.
  for (let date = link.valido_dal; date <= link.valido_al;) {
    const template = shiftTemplate(link.codice, date);
    if (!template || template.linea !== link.linea) {
      problems.push(`Nessun turno ${link.codice} (${link.linea}) valido il ${date} per ${link.trip_id}`);
      break;
    }
    const next = new Date(`${template.valido_al}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    date = next.toISOString().slice(0, 10);
  }
}

console.log(`${shiftCatalog.length} schede turno, ${shiftTripLinks.length} tratti GTFS, ${problems.length} problemi.`);
for (const problem of problems) console.error(`- ${problem}`);
if (problems.length) process.exitCode = 1;
