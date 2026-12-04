// Adapter for the municipal detail page, not an invented listing endpoint.
import {municipalCoverage} from './ordinances-coverage.js';
const ORIGIN='https://www.comune.venezia.it';
const clean=s=>String(s??'').replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160);/gi,' ').replace(/&amp;/gi,'&').replace(/&(?:agrave|#224);/gi,'à').replace(/&(?:rsquo|#8217|apos);/gi,"'").replace(/\s+/g,' ').trim();
const key=s=>clean(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
export function parseComuneDetail(html,practiceId){
 if(typeof html!=='string'||html.length>1024*1024||!/^\d{1,12}$/.test(String(practiceId)))throw Error('Scheda non valida');
 const heading=/<h[1-6]\b[^>]*>\s*Dettagli ordinanza\s*<\/h[1-6]>/i.exec(html);
 if(!heading)throw Error('Scheda ordinanza non riconosciuta');
 const section=html.slice(heading.index);
 const title=clean(/<h[2-6]\b[^>]*>([\s\S]*?)<\/h[2-6]>/i.exec(section.slice(heading[0].length))?.[1]);
 const fields=new Map();
 for(const row of section.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const cells=[...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m=>clean(m[1]));
  if(cells.length===2)fields.set(key(cells[0]),cells[1]);
 }
 const number=fields.get('numero repertorio'),published=fields.get('data repertorio'),ambito=fields.get('ambito'),luogo=fields.get('luogo');
 if(!title||!/^\d+$/.test(number??'')||!published||!ambito||!luogo)throw Error('Metadati essenziali mancanti');
 const url=ORIGIN+'/it/content/ordinanza?idPratica='+practiceId;
 const attachments=[];
 const part=section.split(/<h[1-6]\b[^>]*>\s*Allegati\s*<\/h[1-6]>/i)[1]??'';
 for(const anchor of part.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  try{
   const u=new URL(anchor[1].replace(/&amp;/gi,'&'),url),label=clean(anchor[2]);
   if(u.origin===ORIGIN&&!u.username&&!u.password&&/\.pdf$/i.test(u.pathname)&&/\.pdf$/i.test(label))attachments.push({url:u.href,label});
  }catch{}
 }
 // The new portal may display only a file name, not a clickable href.
 // Record that evidence, but never construct a download URL from a file name.
 const attachmentNames=[...new Set([...attachments.map(a=>a.label),...[...part.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>clean(m[1])).filter(s=>/^[^<>\/\\]{1,250}\.pdf$/i.test(s))])].slice(0,30);
 return {id:'comune:'+practiceId,source:'comune',number,title,url,published,ambito,luogo,attachmentNames,protocol:fields.get('protocollo')??null,
 declaredStart:fields.get('data inizio validita')??null,declaredEnd:fields.get('data fine validita')??null,
 attachments:[...new Map(attachments.map(a=>[a.url,a])).values()],attachmentStatus:attachments.length?'link rilevati, da verificare':attachmentNames.length?'nomi rilevati, download dinamico da verificare':'allegati non acquisiti',validity:'da verificare'};
}

// Accept only a table identified by its official column names. No guessed ID enumeration.
export function parseComuneIndex(html){
 if(typeof html!=='string'||html.length>2*1024*1024)throw Error('Indice comunale non valido');
 const columns=['id pratica','data repertorio','numero repertorio','titolo','ambito','luogo'];
 for(const table of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)){
  const rows=[...table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(r=>[...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>clean(c[1])));
  const header=rows.findIndex(row=>columns.every(col=>row.map(key).includes(col)));
  if(header<0)continue;
  const index=Object.fromEntries(columns.map(col=>[col,rows[header].map(key).indexOf(col)]));
  const records=[],seen=new Set();let unknown=0,rowsFound=0;
  for(const row of rows.slice(header+1)){
   const id=row[index['id pratica']];
   if(!/^\d{1,12}$/.test(id??'')){if(row.length>1)unknown++;continue}
   rowsFound++;
   const ambito=row[index.ambito]||'',luogo=row[index.luogo]||'';
   // If the metadata is absent, keep the candidate for verification.
   if(municipalCoverage({ambito,luogo,title:row[index.titolo]||''})==='estranea')continue;
   if(seen.has(id))continue;seen.add(id);
   records.push({practiceId:id,url:ORIGIN+'/it/content/ordinanza?idPratica='+id,title:row[index.titolo]||'',ambito,luogo,number:row[index['numero repertorio']]||'',published:row[index['data repertorio']]||''});
  }
  if(!rowsFound)throw Error('Tabella senza pratiche caricate');
  return {records,rowsFound,unknown,partial:true};
 }
 throw Error('Colonne indice comunale non riconosciute');
}
