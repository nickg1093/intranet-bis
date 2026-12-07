// Due fasi: prepara e confronta un nuovo feed, poi attiva soltanto il CSV
// revisionato. Il feed in produzione non cambia durante l'anteprima.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const currentPath = join(root, 'resources/gtfs/alilaguna.json');
const linksPath = join(root, 'resources/shift-trips.csv');
const review = join(root, '.gtfs-review');
const candidatePath = join(review, 'alilaguna.json');
const proposedPath = join(review, 'shift-trips.csv');
const reportPath = join(review, 'rapporto.md');
const inventoryPath = join(review, 'corse.csv');
const mode = process.argv[2] === '--apply' ? 'apply' : 'prepare';
if(mode==='apply')throw Error('Il feed iniziale è immutabile. Usa Actions → Aggiorna GTFS Alilaguna; la pubblicazione avviene nel ramo dati.');
const load = file => JSON.parse(readFileSync(file, 'utf8'));
const lines = file => readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/);
const dates = feed => {
  const all = Object.values(feed.calendar || {});
  return [feed.feedInfo?.startDate || all.map(row => row.startDate).sort()[0],
    feed.feedInfo?.endDate || all.map(row => row.endDate).sort().at(-1)];
};
const time = value => String(value || '').slice(0, 5);
function signature(feed, id) {
  const trip = feed.trips[id];
  if (!trip) return null;
  const stops = feed.departures.filter(row => row.tripId === id)
    .sort((a, b) => a.stopSequence - b.stopSequence)
    .map(row => `${row.stopId}@${time(row.time)}`);
  if (trip.terminus) stops.push(`${trip.terminus.stopId}@${time(trip.terminus.time)}`);
  return `${trip.routeId}|${stops.join('|')}`;
}
function tripIndex(feed) {
  const result = new Map();
  for (const id of Object.keys(feed.trips)) {
    const key = signature(feed, id);
    if (key) result.set(key, [...(result.get(key) || []), id]);
  }
  return result;
}
const run = (file, args = []) => {
  const result = spawnSync(process.execPath, [join(root, file), ...args], { cwd: root, encoding: 'utf8', timeout: 120_000 });
  if (result.error || result.status !== 0) throw new Error(`${file}: ${result.stderr || result.stdout || result.error?.message}`);
  return result.stdout.trim();
};
const checkTests = () => {
  const result = spawnSync(process.execPath, ['--test'], { cwd: root, encoding: 'utf8', timeout: 120_000 });
  if (result.error || result.status !== 0) throw new Error(`Test: ${result.stderr || result.stdout || result.error?.message}`);
  return 'Test applicativi superati.';
};

if (mode === 'prepare') {
  mkdirSync(review, { recursive: true });
  const zip = process.argv[2];
  const args = [...(zip ? ['--zip', resolve(zip)] : []), '--output', candidatePath];
  console.log(run('scripts/update-gtfs.mjs', args));
  const oldFeed = load(currentPath), nextFeed = load(candidatePath);
  const [oldStart, oldEnd] = dates(oldFeed), [newStart, newEnd] = dates(nextFeed);
  const index = tripIndex(nextFeed);
  const oldLines = lines(linksPath);
  const columns = oldLines[0].split(';');
  const idIndex = columns.indexOf('trip_id'), codeIndex = columns.indexOf('codice');
  if (idIndex < 0 || codeIndex < 0) throw new Error('shift-trips.csv non ha le colonne attese.');
  const proposed = [oldLines[0]], changes = [], unresolved = [], unchanged = [];
  for (const [i, line] of oldLines.slice(1).entries()) {
    if (!line || line.startsWith('#')) { proposed.push(line); continue; }
    const cells = line.split(';');
    if (cells.length !== columns.length) throw new Error(`shift-trips.csv, riga ${i + 2}: colonne non valide.`);
    const oldId = cells[idIndex];
    const oldKey = signature(oldFeed, oldId);
    const candidates = oldKey ? index.get(oldKey) || [] : [];
    // Anche con ID invariato, orari/fermate cambiati richiedono revisione.
    if (candidates.length === 1) {
      cells[idIndex] = candidates[0];
      (oldId === candidates[0] ? unchanged : changes).push(`${cells[codeIndex]}: ${oldId} → ${candidates[0]}`);
    } else {
      unresolved.push(`riga ${i + 2} · ${cells[codeIndex]} · ${oldId}${candidates.length > 1 ? ` · ${candidates.length} corse possibili` : ' · nessuna corrispondenza esatta'}`);
    }
    proposed.push(cells.join(';'));
  }
  writeFileSync(proposedPath, `${proposed.join('\n')}\n`);
  const catalogLines = lines(join(root, 'resources/shift-catalog.csv'));
  const catalogColumns = catalogLines[0].split(';');
  const machineByCode = new Map();
  for (const line of catalogLines.slice(1)) {
    if (!line || line.startsWith('#')) continue;
    const cells = line.split(';');
    const code = cells[catalogColumns.indexOf('codice')];
    const machine = cells[catalogColumns.indexOf('turno_macchina')];
    if (code && machine) machineByCode.set(code, [...new Set([...(machineByCode.get(code) || []), machine])]);
  }
  const codesByTrip = new Map();
  for (const line of proposed.slice(1)) {
    if (!line || line.startsWith('#')) continue;
    const cells = line.split(';');
    const id = cells[idIndex], code = cells[codeIndex];
    codesByTrip.set(id, [...new Set([...(codesByTrip.get(id) || []), code])]);
  }
  const csvCell = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const inventory = ['linea;trip_id;da;partenza;a;arrivo;turni_personale;turni_macchina'];
  for (const [id, trip] of Object.entries(nextFeed.trips)) {
    const stops = nextFeed.departures.filter(row => row.tripId === id).sort((a, b) => a.stopSequence - b.stopSequence);
    const first = stops[0], last = trip.terminus;
    const codes = codesByTrip.get(id) || [];
    inventory.push([nextFeed.routes[trip.routeId]?.shortName || trip.routeId, id,
      first?.stopName || trip.origin, time(first?.time), last?.name || trip.destination,
      time(last?.time), codes.join(' / '),
      [...new Set(codes.flatMap(code => machineByCode.get(code) || []))].join(' / ')]
      .map(csvCell).join(';'));
  }
  writeFileSync(inventoryPath, `${inventory.join('\n')}\n`);
  const report = [
    '# Verifica nuovo GTFS', '',
    `Feed attuale: ${oldFeed.feedInfo?.version || 'senza versione'} (${oldStart || '?'}–${oldEnd || '?'})`,
    `Nuovo feed: ${nextFeed.feedInfo?.version || 'senza versione'} (${newStart || '?'}–${newEnd || '?'})`,
    `Corse: ${Object.keys(oldFeed.trips).length} → ${Object.keys(nextFeed.trips).length}`,
    `Associazioni invariate: ${unchanged.length}; ID sostituiti con corrispondenza esatta: ${changes.length}; da rivedere: ${unresolved.length}.`, '',
    'Le corrispondenze confrontano linea, sequenza fermate e orari al minuto. Nessuna associazione dubbia viene cambiata automaticamente.', '',
    '## ID proposti', ...(changes.length ? changes.map(row => `- ${row}`) : ['- Nessuno']), '',
    '## Da rivedere nel CSV proposto', ...(unresolved.length ? unresolved.map(row => `- ${row}`) : ['- Nessuno']), '',
    'Controllare anche i periodi di validità in shift-catalog.csv e shift-trips.csv. Se cambia il prospetto dei turni, aggiungere nuove righe con le nuove date senza riscrivere i turni già salvati.'
  ].join('\n');
  writeFileSync(reportPath, `${report}\n`);
  console.log(`Anteprima pronta in ${review}. Apri rapporto.md e corse.csv; correggi shift-trips.csv se necessario.`);
} else {
  if (!existsSync(candidatePath) || !existsSync(proposedPath)) throw new Error('Anteprima mancante: esegui prima gtfs:prepare.');
  const report = readFileSync(reportPath, 'utf8');
  if (/da rivedere: [1-9]/.test(report) && !process.argv.includes('--accept-reviewed'))
    throw new Error('Il rapporto contiene associazioni da rivedere. Correggi il CSV proposto e usa --accept-reviewed solo dopo la revisione.');
  const oldFeed = readFileSync(currentPath), oldLinks = readFileSync(linksPath);
  const nextFeed = readFileSync(candidatePath), nextLinks = readFileSync(proposedPath);
  if (nextFeed.equals(oldFeed) && nextLinks.equals(oldLinks)) { console.log('GTFS e associazioni già aggiornati.'); process.exit(0); }
  try {
    writeFileSync(`${currentPath}.next`, nextFeed); renameSync(`${currentPath}.next`, currentPath);
    writeFileSync(`${linksPath}.next`, nextLinks); renameSync(`${linksPath}.next`, linksPath);
    console.log(run('scripts/validate-shifts.mjs'));
    console.log(checkTests());
    console.log('Nuovo GTFS attivato. Verifica gli orari nell’app prima di pubblicare.');
  } catch (error) {
    writeFileSync(currentPath, oldFeed); writeFileSync(linksPath, oldLinks);
    throw new Error(`Aggiornamento annullato; file precedenti ripristinati. ${error.message}`);
  }
}
