/** Importa in modo ripetibile le schede delle imbarcazioni da CSV separato da ;. */
import { readFile } from 'node:fs/promises';

const REQUIRED_COLUMNS = ['nome', 'portata_passeggeri'];

function parseDelimited(text, delimiter = ';') {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  text = text.replace(/^\uFEFF/, '');

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { value += '"'; index++; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(value.trim()); value = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[index + 1] === '\n') index++;
      row.push(value.trim()); value = '';
      if (row.some(cell => cell !== '')) rows.push(row);
      row = [];
    } else value += char;
  }
  if (value !== '' || row.length) {
    row.push(value.trim());
    if (row.some(cell => cell !== '')) rows.push(row);
  }
  return rows;
}

export function parseBoatsCsv(text) {
  const rows = parseDelimited(text).filter(row => !row[0]?.startsWith('#'));
  if (!rows.length) throw new Error('boats.csv è vuoto: inserire l’intestazione e almeno una imbarcazione.');

  const headers = rows.shift().map(value => value.trim().toLocaleLowerCase('it'));
  const missing = REQUIRED_COLUMNS.filter(column => !headers.includes(column));
  if (missing.length) throw new Error(`boats.csv: colonne mancanti: ${missing.join(', ')}`);

  const items = rows.map((cells, offset) => {
    const record = Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']));
    const line = offset + 2;
    const name = record.nome.trim();
    const registration = (record.targa || '').trim() || null;
    const capacityText = record.portata_passeggeri.trim();
    const tronchettoText = (record.soglia_tronchetto_cm || '').trim();
    const scomenzeraText = (record.soglia_scomenzera_cm || '').trim();
    const capacity = Number(capacityText);
    const tronchetto = tronchettoText ? Number(tronchettoText.replace(',', '.')) : null;
    const scomenzera = scomenzeraText ? Number(scomenzeraText.replace(',', '.')) : null;
    if (!name) throw new Error(`boats.csv riga ${line}: nome obbligatorio.`);
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error(`boats.csv riga ${line}: portata_passeggeri deve essere un intero positivo.`);
    if ((tronchettoText && !Number.isFinite(tronchetto)) || (scomenzeraText && !Number.isFinite(scomenzera))) {
      throw new Error(`boats.csv riga ${line}: le soglie compilate devono essere numeri in centimetri.`);
    }
    return { nome: name, targa: registration, portata_passeggeri: capacity, soglia_tronchetto: tronchetto, soglia_scomenzera: scomenzera };
  });

  const seenTags = new Set();
  const seenNames = new Set();
  for (const item of items) {
    const tag = item.targa?.toLocaleUpperCase('it');
    const name = item.nome.toLocaleLowerCase('it');
    if ((tag && seenTags.has(tag)) || seenNames.has(name)) throw new Error(`boats.csv: targa o nome duplicato per ${item.nome}.`);
    if (tag) seenTags.add(tag);
    seenNames.add(name);
  }
  return items;
}

export async function syncBoatsFromCsv(database, filePath) {
  const contents = await readFile(filePath, 'utf8');
  const boats = parseBoatsCsv(contents);
  const upsert = database.prepare(`
    INSERT INTO boats (nome, targa, portata_passeggeri, soglia_tronchetto, soglia_scomenzera)
    VALUES (@nome, @targa, @portata_passeggeri, @soglia_tronchetto, @soglia_scomenzera)
    ON CONFLICT(nome) DO UPDATE SET
      targa = COALESCE(excluded.targa, boats.targa),
      portata_passeggeri = excluded.portata_passeggeri,
      soglia_tronchetto = COALESCE(excluded.soglia_tronchetto, boats.soglia_tronchetto),
      soglia_scomenzera = COALESCE(excluded.soglia_scomenzera, boats.soglia_scomenzera)
    WHERE boats.targa IS NOT COALESCE(excluded.targa, boats.targa)
       OR boats.portata_passeggeri IS NOT excluded.portata_passeggeri
       OR boats.soglia_tronchetto IS NOT COALESCE(excluded.soglia_tronchetto, boats.soglia_tronchetto)
       OR boats.soglia_scomenzera IS NOT COALESCE(excluded.soglia_scomenzera, boats.soglia_scomenzera)
  `);
  const upsertAll = database.transaction(items => items.forEach(item => upsert.run(item)));
  upsertAll(boats);
  return boats.length;
}

