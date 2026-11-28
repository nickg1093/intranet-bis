import {withReserve,enabled as hubEnabled} from './hub-reserve.js';
import db from '../config/database.js';
/**
 * Stato delle barriere dalla sola tabella pubblica dell'Autorità per la Laguna.
 * Una cache e una richiesta condivise servono tutti gli utenti del processo:
 * il numero di accessi alla fonte non cresce con i dipendenti collegati.
 */
export const MOSE_SOURCE = 'https://www.autoritalaguna.it/operativita-m-o-s-e/';
const TTL_IDLE = 10 * 60_000;
const TTL_MOVING = 4 * 60_000;
const TTL_ERROR = 5 * 60_000;
const STALE_AFTER = 45 * 60_000;
const MAX_HTML_BYTES = 3_000_000;

const STATES = [
  [/programmat/i, 'programmato', 'giallo'],
  [/fase di sollevamento|in sollevamento/i, 'sollevamento', 'arancio'],
  [/abbassament|in rientro|fase di rientro/i, 'abbassamento', 'arancio'],
  [/sollevat|alzat|chius/i, 'sollevata', 'rosso'],
  [/recesso|a riposo|abbassat|apert/i, 'recesso', 'verde']
];
const RANK = { sconosciuto: 0, recesso: 1, programmato: 2, abbassamento: 3, sollevamento: 4, sollevata: 5 };
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', agrave: 'à', egrave: 'è', eacute: 'é', igrave: 'ì', ograve: 'ò', ugrave: 'ù' };

function plainText(html) {
  return String(html).replace(/<[^>]*>/g, ' ').replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, entity) => {
    if (entity[0] !== '#') return ENTITIES[entity.toLowerCase()] ?? whole;
    const hexadecimal = entity[1]?.toLowerCase() === 'x';
    const code = Number.parseInt(entity.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  }).replace(/\s+/g, ' ').trim();
}

function tables(html) {
  return [...String(html).matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(match => {
    const body = match[1];
    const head = [...(body.match(/<thead\b[\s\S]*?<\/thead>/i)?.[0] || '').matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)]
      .map(cell => plainText(cell[1]));
    const rows = [...(body.match(/<tbody\b[\s\S]*?<\/tbody>/i)?.[0] || body).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map(row => [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => plainText(cell[1])))
      .filter(row => row.length);
    return { head, rows };
  });
}

function classify(value) {
  for (const [pattern, state, colour] of STATES) if (pattern.test(value)) return { state, colour };
  return { state: 'sconosciuto', colour: 'grigio' };
}

/** Rifiuta la pagina se mancano la tabella attesa o le quattro barriere. */
export function parseMose(html) {
  const parsedTables = tables(html);
  const column = (table, pattern) => table.head.findIndex(title => pattern.test(title));
  const table = parsedTables.find(item => column(item, /^bocche di porto$/i) >= 0 &&
    column(item, /^barriere$/i) >= 0 && column(item, /^stato$/i) >= 0);
  if (!table) return null;
  const boccaIndex = column(table, /^bocche di porto$/i);
  const barrierIndex = column(table, /^barriere$/i);
  const stateIndex = column(table, /^stato$/i);
  const updatedIndex = column(table, /last_edited_at/i);
  const barriers = table.rows.filter(row => row[barrierIndex] && row[boccaIndex]).map(row => {
    const state = classify(row[stateIndex] || '');
    return { bocca: row[boccaIndex].slice(0, 80), barriera: row[barrierIndex].slice(0, 80),
      stato: state.state, colore: state.colour, testo: String(row[stateIndex] || '').slice(0, 120),
      aggiornato: updatedIndex >= 0 ? String(row[updatedIndex] || '').slice(0, 40) : '' };
  });
  if (barriers.length !== 4 || new Set(barriers.map(item => item.barriera)).size !== 4) return null;

  const eventTable = parsedTables.find(item => column(item, /^data$/i) >= 0 && column(item, /^orario$/i) >= 0);
  const eventRow = eventTable?.rows.find(row => row[column(eventTable, /^data$/i)] && row[column(eventTable, /^orario$/i)]);
  const evento = eventRow ? {
    data: eventRow[column(eventTable, /^data$/i)].slice(0, 40),
    orario: eventRow[column(eventTable, /^orario$/i)].slice(0, 40)
  } : null;

  const strongest = barriers.reduce((best, item) => RANK[item.stato] > RANK[best.stato] ? item : best);
  const count = state => barriers.filter(item => item.stato === state).length;
  const total = barriers.length;
  const quantity = (state, singular, plural) => count(state) === total
    ? `tutte le barriere ${plural}` : count(state) === 1
      ? `1 barriera ${singular} su ${total}` : `${count(state)} barriere ${plural} su ${total}`;
  const titolo = count('recesso') === total ? 'MOSE non attivo: paratoie in recesso'
    : count('sollevata') ? `MOSE attivo: ${quantity('sollevata', 'sollevata', 'sollevate')}`
      : count('sollevamento') ? `MOSE in attivazione: ${quantity('sollevamento', 'in sollevamento', 'in sollevamento')}`
        : count('abbassamento') ? `MOSE in rientro: ${quantity('abbassamento', 'in abbassamento', 'in abbassamento')}`
          : count('programmato') ? 'Sollevamento del MOSE programmato'
            : 'Stato del MOSE non riconosciuto';
  return { stato: strongest.stato, colore: strongest.colore, titolo, barriere: barriers, evento };
}

let current = null;
let fetchedAt = 0;
let failedAt = 0;
let inFlight = null;
let restored=false;
try {
  const saved=JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='mose_snapshot_v1'").get()?.value || 'null');
  if(saved?.state?.barriere?.length===4 && Number.isFinite(Date.parse(saved.checked_at))) {
    current=saved.state;fetchedAt=Date.parse(saved.checked_at);restored=true;
  }
}catch { /* Corrupt optional cache never blocks startup. */ }

async function boundedHtml(response) {
  if (Number(response.headers.get('content-length')) > MAX_HTML_BYTES) throw new Error('Pagina troppo grande');
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0, complete = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) { complete = true; break; }
      length += value.byteLength;
      if (length > MAX_HTML_BYTES) throw new Error('Pagina troppo grande');
      chunks.push(value);
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length).toString('utf8');
}

export async function refreshMose({ fetchFn = globalThis.fetch, now = Date.now() } = {}) {
  if (inFlight) return inFlight;
  const ttl = current && current.stato !== 'recesso' ? TTL_MOVING : TTL_IDLE;
  if (now - fetchedAt < ttl || now - failedAt < TTL_ERROR) return snapshotMose(now);
  inFlight = (async () => {
    try {
      const validate=html=>{const p=parseMose(html);if(!p)throw Error('Tabella MOSE non riconosciuta');return p;};
      const result=await withReserve(async()=>{const response=await fetchFn(MOSE_SOURCE,{headers:{Accept:'text/html','User-Agent':'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)'},signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('HTTP '+response.status);return {p:validate(await boundedHtml(response)),at:now};},MOSE_SOURCE,{fetchFn,maxBytes:MAX_HTML_BYTES,now,parse:(html,meta)=>{if(!Number.isFinite(meta.checkedAt)||meta.checkedAt>now+300000||now-meta.checkedAt>STALE_AFTER)throw Error('MOSE Hub obsoleto');return {p:validate(html),at:meta.checkedAt};}});
      if(!current||result.at>=fetchedAt){current=result.p;fetchedAt=result.at;restored=false;}
      db.prepare("INSERT INTO app_settings(key,value) VALUES('mose_snapshot_v1',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .run(JSON.stringify({state:current,checked_at:new Date(fetchedAt).toISOString()}));
      failedAt = 0;
    } catch (error) {
      failedAt = now;
      console.warn('Stato MOSE:', error.message);
    } finally { inFlight = null; }
    return snapshotMose(now);
  })();
  return inFlight;
}

export function snapshotMose(now = Date.now()) {
  if (!current) return { available:false,stale:true,fonte:MOSE_SOURCE,
    checked_at:failedAt ? new Date(failedAt).toISOString() : null,last_check_ok:failedAt ? false : null };
  return { ...current, available:true,restored,checked_at:new Date(Math.max(fetchedAt,failedAt)).toISOString(),last_check_ok:failedAt<=fetchedAt, stale: now - fetchedAt > STALE_AFTER,
    letto: new Date(fetchedAt).toISOString(), fonte: MOSE_SOURCE };
}

export function resetMoseForTest() { current = null; fetchedAt = 0; failedAt = 0; inFlight = null;restored=false; }

let collector=null;
export function startMoseCollector(){
  if(collector)return;
  const collect=()=>refreshMose().catch(()=>{});collect();
  collector=setInterval(collect,60000);collector.unref();
}
export async function stopMoseCollector(){clearInterval(collector);collector=null;await inFlight;}
