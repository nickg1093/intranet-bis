// Adapter for the municipal detail page, not an invented listing endpoint.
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
 return {id:'comune:'+practiceId,source:'comune',number,title,url,published,ambito,luogo,protocol:fields.get('protocollo')??null,
 declaredStart:fields.get('data inizio validita')??null,declaredEnd:fields.get('data fine validita')??null,
 attachments:[...new Map(attachments.map(a=>[a.url,a])).values()],attachmentStatus:attachments.length?'link rilevati, da verificare':'allegati non acquisiti',validity:'da verificare'};
}
