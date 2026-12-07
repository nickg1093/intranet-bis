// Scarica e normalizza il GTFS Alilaguna: partenze alle fermate ordinarie,
// arrivo solo al capolinea finale. Shape e coordinate restano dati statici.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {convertZip,downloadZip} from '../src/services/gtfs-normalize.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const activeOutput = path.join(root, 'resources', 'gtfs', 'alilaguna.json');
const argument = name => { const index = process.argv.indexOf(name); return index < 0 ? null : process.argv[index + 1]; };
const sourceFile = argument('--zip');
const output = path.resolve(argument('--output') || activeOutput);

if(output===activeOutput)throw Error('Feed iniziale immutabile: usa --output per una verifica isolata oppure Actions → Aggiorna GTFS Alilaguna.');
const bytes=sourceFile?new Uint8Array(fs.readFileSync(path.resolve(sourceFile))):await downloadZip();
const data=convertZip(bytes);
const sourceHash=data.sourceHash;
fs.mkdirSync(path.dirname(output), { recursive: true });
if (fs.existsSync(output)) {
  try {
    const previous = JSON.parse(fs.readFileSync(output, 'utf8'));
    const isDepartureOnly = previous.schemaVersion >= 4 && previous.departures.every(row => row.timeType === 'partenza');
    if (previous.sourceHash === sourceHash && isDepartureOnly) {
      console.log(`GTFS ${data.feedInfo.version || '(senza versione)'} invariato.`);
      process.exit(0);
    }
    if (output === activeOutput) {
      throw new Error('Nuovo GTFS rilevato: prepara e verifica le associazioni con npm run gtfs:prepare prima di attivarlo.');
    }
  } catch (error) {
    if (error.message.startsWith('Nuovo GTFS rilevato:')) throw error;
    /* File precedente incompleto: si procede solo dopo aver validato il nuovo feed. */
  }
}
const temporary = `${output}.tmp`;
const previousBytes = output === activeOutput && fs.existsSync(output) ? fs.readFileSync(output) : null;
fs.writeFileSync(temporary, JSON.stringify(data));
fs.renameSync(temporary, output);
if (output === activeOutput && previousBytes) {
  const check = spawnSync(process.execPath, [path.join(root, 'scripts/validate-shifts.mjs')],
    { cwd: root, encoding: 'utf8', timeout: 120_000 });
  if (check.error || check.status !== 0) {
    fs.writeFileSync(output, previousBytes);
    throw new Error(`Nuovo GTFS non pubblicato: associazioni dei turni da rivedere. ${check.stderr || check.stdout || check.error?.message}`);
  }
}
console.log(`GTFS ${data.feedInfo.version || '(senza versione)'}: ${data.departures.length} orari normalizzati in ${path.relative(root, output)}`);
