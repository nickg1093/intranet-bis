/** Importa in modo ripetibile le schede delle imbarcazioni da CSV separato da ;. */
import { readFile } from 'node:fs/promises';

const CORE_COLUMNS = new Set(['id','nome','targa','portata_passeggeri','equipaggio','tronchetto','scomenzera','guglie',
  'soglia_tronchetto_cm','soglia_scomenzera_cm','soglia_guglie_cm']);
const keyOf=value=>value.trim().toLocaleLowerCase('it').replace(/\s+/g,'_');
const TYPES=new Set(['text','number','integer','boolean','date']);
export function validateBoatColumns(config={}) {
  if(!config || typeof config!=='object' || Array.isArray(config))throw Error('Configurazione colonne non valida.');
  for(const [key,item] of Object.entries(config)) {
    if(CORE_COLUMNS.has(key)||!item||typeof item!=='object'||Array.isArray(item)||
      item.type!=null&&!TYPES.has(item.type)||item.label!=null&&(typeof item.label!=='string'||item.label.length>100)||
      item.unit!=null&&(typeof item.unit!=='string'||item.unit.length>30)||item.order!=null&&!Number.isFinite(item.order)||
      item.visible!=null&&typeof item.visible!=='boolean')throw Error('Configurazione colonna non valida: '+key);
  }
  return config;
}
function attributeValue(value,type,key,line) {
  if(!value)return null;
  if(value.length>1000)throw Error(`boats.csv riga ${line}: ${key} troppo lungo.`);
  if(type==='text')return value;
  if(type==='boolean') {
    if(/^(true|1|sì|si|yes)$/i.test(value))return true;
    if(/^(false|0|no)$/i.test(value))return false;
  } else if(type==='date') {
    if(/^\d{4}-\d{2}-\d{2}$/.test(value)&&!isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value)return value;
  } else {
    const number=Number(value.replace(',','.'));
    if(/^-?\d+(?:[.,]\d+)?$/.test(value)&&Number.isFinite(number)&&(type!=='integer'||Number.isSafeInteger(number)))return number;
  }
  throw Error(`boats.csv riga ${line}: ${key} non è di tipo ${type}.`);
}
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
  if (quoted) throw Error('boats.csv: virgolette non chiuse.');
  if (value !== '' || row.length) {
    row.push(value.trim());
    if (row.some(cell => cell !== '')) rows.push(row);
  }
  return rows;
}

export function parseBoatsCsv(text, columns = {}) {
  validateBoatColumns(columns);
  const delimiter=[';','\t',','].find(separator=>{
    const head=parseDelimited(text,separator).find(row=>!row[0]?.startsWith('#'));
    return head && REQUIRED_COLUMNS.every(key=>head.map(keyOf).includes(key));
  }) || ';';
  const rows = parseDelimited(text,delimiter).filter(row => !row[0]?.startsWith('#'));
  if (!rows.length) throw new Error('boats.csv è vuoto: inserire l’intestazione e almeno una imbarcazione.');

  const labels=rows.shift();
  const headers = labels.map(keyOf);
  if(headers.some(key=>!key||key.length>80||['__proto__','constructor','prototype'].includes(key))||new Set(headers).size!==headers.length)
    throw Error('boats.csv: intestazioni vuote, duplicate o non valide.');
  const missing = REQUIRED_COLUMNS.filter(column => !headers.includes(column));
  if (missing.length) throw new Error(`boats.csv: colonne mancanti: ${missing.join(', ')}`);

  const items = rows.map((cells, offset) => {
    if(cells.length>headers.length)throw Error('boats.csv: numero di celle superiore alle intestazioni.');
    const record = Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']));
    const line = offset + 2;
    const name = record.nome.trim();
    const registration = (record.targa || '').trim() || null;
    const capacityText = record.portata_passeggeri.trim();
    const crewText = (record.equipaggio || '').trim();
    const thresholdText = key => (record[key] || record[`soglia_${key}_cm`] || '').trim();
    const tronchettoText = thresholdText('tronchetto');
    const scomenzeraText = thresholdText('scomenzera');
    const guglieText = thresholdText('guglie');
    const capacity = Number(capacityText);
    const crew = crewText ? Number(crewText) : null;
    const tronchetto = tronchettoText ? Number(tronchettoText.replace(',', '.')) : null;
    const scomenzera = scomenzeraText ? Number(scomenzeraText.replace(',', '.')) : null;
    const guglie = guglieText ? Number(guglieText.replace(',', '.')) : null;
    if (!name) throw new Error(`boats.csv riga ${line}: nome obbligatorio.`);
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error(`boats.csv riga ${line}: portata_passeggeri deve essere un intero positivo.`);
    if (crewText && (!Number.isInteger(crew) || crew < 1 || crew > 20)) throw new Error(`boats.csv riga ${line}: equipaggio non valido.`);
    if ([tronchetto, scomenzera, guglie].some(value => value !== null && (!Number.isFinite(value) || value < -200 || value > 300))) {
      throw new Error(`boats.csv riga ${line}: le soglie compilate devono essere numeri in centimetri.`);
    }
    const attributes=headers.flatMap((key,index)=>{
      if(CORE_COLUMNS.has(key))return [];
      const config=columns[key] || {},type=config.type || 'text';
      return [{key,label:config.label || labels[index],type,unit:config.unit || '',order:config.order ?? index,
        visible:config.visible!==false,value:attributeValue(record[key],type,key,line)}];
    }).sort((a,b)=>a.order-b.order);
    const id=record.id ? Number(record.id) : null;
    if(id!==null&&(!Number.isSafeInteger(id)||id<1))throw Error(`boats.csv riga ${line}: id non valido.`);
    return { ...(id!==null?{id}:{}), attributes_json:JSON.stringify(attributes), nome: name, targa: registration, portata_passeggeri: capacity, equipaggio: crew,
      soglia_tronchetto: tronchetto, soglia_scomenzera: scomenzera, soglia_guglie: guglie };
  });

  const seenIds=new Set();
  const seenTags = new Set();
  const seenNames = new Set();
  for (const item of items) {
    if(item.id&&seenIds.has(item.id))throw Error('boats.csv: id duplicato.');
    if(item.id)seenIds.add(item.id);
    const tag = item.targa?.toLocaleUpperCase('it');
    const name = item.nome.toLocaleLowerCase('it');
    if ((tag && seenTags.has(tag)) || seenNames.has(name)) throw new Error(`boats.csv: targa o nome duplicato per ${item.nome}.`);
    if (tag) seenTags.add(tag);
    seenNames.add(name);
  }
  return items;
}

export async function readBoatsFiles(filePath) {
  const bytes = await readFile(filePath);
  const contents=bytes[0]===0xff&&bytes[1]===0xfe ? bytes.subarray(2).toString('utf16le') :
    new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  let config={};
  try {config=JSON.parse(await readFile(filePath.replace(/\.csv$/i,'.columns.json'),'utf8'));}
  catch(error){if(error.code!=='ENOENT')throw error;}
  return {schemaVersion:1,csv:contents,columns:config};
}

export async function syncBoatsFromCsv(database, filePath) {
  const {csv,columns}=await readBoatsFiles(filePath);
  return syncBoatsRows(database,parseBoatsCsv(csv,columns));
}

// The same transaction is used by startup and the verified remote reader.
export function syncBoatsRows(database, boats) {
  if(!database.prepare('PRAGMA table_info(boats)').all().some(column=>column.name==='attributes_json'))
    database.exec("ALTER TABLE boats ADD COLUMN attributes_json TEXT NOT NULL DEFAULT '[]'");
  const upsert = database.prepare(`
    INSERT INTO boats (nome, targa, portata_passeggeri, equipaggio, soglia_tronchetto, soglia_scomenzera, soglia_guglie, attributes_json)
    VALUES (@nome, @targa, @portata_passeggeri, @equipaggio, @soglia_tronchetto, @soglia_scomenzera, @soglia_guglie, @attributes_json)
    ON CONFLICT(nome) DO UPDATE SET
      targa = excluded.targa,
      portata_passeggeri = excluded.portata_passeggeri,
      equipaggio = excluded.equipaggio,
      soglia_tronchetto = excluded.soglia_tronchetto,
      soglia_scomenzera = excluded.soglia_scomenzera,
      soglia_guglie = excluded.soglia_guglie,
      attributes_json = excluded.attributes_json
    WHERE boats.targa IS NOT excluded.targa
       OR boats.portata_passeggeri IS NOT excluded.portata_passeggeri
       OR boats.equipaggio IS NOT excluded.equipaggio
       OR boats.soglia_tronchetto IS NOT excluded.soglia_tronchetto
       OR boats.soglia_scomenzera IS NOT excluded.soglia_scomenzera
       OR boats.soglia_guglie IS NOT excluded.soglia_guglie
       OR boats.attributes_json IS NOT excluded.attributes_json
  `);
  const upsertAll = database.transaction(items => {
    for(const item of items) {
      if(item.id) {
        const previous=database.prepare('SELECT id FROM boats WHERE id=?').get(item.id);
        if(!previous)throw Error('boats.csv: id inesistente '+item.id+'. Omettere id per una nuova unità.');
        database.prepare('UPDATE boats SET nome=? WHERE id=? AND nome<>?').run(item.nome,item.id,item.nome);
      }
      upsert.run(item);
    }
  });
  upsertAll(boats);
  return boats.length;
}

