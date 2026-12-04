import {declaredGroup,groupLabels,localDay} from './ordinances-periods.js';
let initialized=false,flight=null,data=null;
const el=id=>document.getElementById(id);
function node(tag,text,className){
  const n=document.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n;
}
function link(text,url){
  const a=node('a',text);try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||!['www.autoritalaguna.it','www.comune.venezia.it','www.guardiacostiera.gov.it','trasparenza.mit.gov.it'].includes(u.hostname))return node('span',text);a.href=u.href;}catch{return node('span',text)}
  a.target='_blank';a.rel='noopener noreferrer';return a;
}
const fmt=new Intl.DateTimeFormat('it-IT',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Europe/Rome'});
const names={laguna:'Autorità per la Laguna',comune:'Comune di Venezia',capitaneria:'Capitaneria di Porto',provveditorato:'Provveditorato OO.PP.'};
const normalize=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('it');
const date=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)?s.split('-').reverse().join('/'):s;
function renderEvidence(row,r){
 const a=r.analysis||r.previousAnalysis;
 if(!a)return;
 const d=node('details',null,'meteo-sources-details');
 d.append(node('summary','Estratti e periodi rilevati'));
 if(r.previousAnalysis)d.append(node('p','Analisi precedente: '+fmt.format(new Date(r.previousCheckedAt))+'. Il PDF pubblicato potrebbe essere cambiato.','measurement-meta'));
 if(a.zones?.length)d.append(node('p','Zone citate: '+a.zones.join(', ')));
 for(const p of a.periods||[])d.append(node('p','Periodo dichiarato: '+date(p.start)+' – '+date(p.end)+' (validità da verificare)','measurement-meta'));
 for(const h of a.hours||[])d.append(node('p','Fascia oraria citata: '+h.start+' – '+h.end+(h.overnight?' (oltre mezzanotte)':'')+' · '+(h.page?'pag. '+h.page:'titolo')+' · '+h.text,'measurement-meta'));
 for(const ref of a.references||[])d.append(node('p','Riferimento ad altra ordinanza: '+ref.number+' · '+ref.action+' · '+(ref.page?'pag. '+ref.page:'titolo')+' · '+ref.text+' (effetto da verificare)','measurement-meta'));
 for(const e of a.evidence||[])d.append(node('p','Pag. '+e.page+' · '+e.text+(e.truncated?' […]':'')));
 row.append(d);
}
function render(){
  if(!data)return;
  const filter=el('ordinances-source').value,query=normalize(el('ordinances-query').value).trim();
  const day=localDay(),period=el('ordinances-period').value;
  const records=data.records.filter(r=>(period==='all'||declaredGroup(r,day)===period)&&(filter==='all'||r.source===filter)&&normalize([r.number,r.description,r.relevance,...(r.analysis?.zones||r.previousAnalysis?.zones||[]),...(r.analysis?.evidence||r.previousAnalysis?.evidence||[]).map(e=>e.text),...(r.analysis?.references||r.previousAnalysis?.references||[]).map(e=>e.number+' '+e.text)].join(' ')).includes(query));
  const list=el('ordinances-list');list.replaceChildren();
  for(const r of records){
    const row=node('article',null,'meteo-source');
    const heading=node('h3','Ordinanza '+r.number);
    row.append(heading,node('p',(names[r.source]||r.source)+' · '+r.relevance,'measurement-meta'),node('p',r.description));
    row.append(node('p',groupLabels[declaredGroup(r,day)],'measurement-meta'));
    if(r.published)row.append(node('p','Pubblicazione: '+r.published,'measurement-meta'));
    if(r.declaredStart||r.declaredEnd)row.append(node('p','Date dichiarate nella scheda: '+(r.declaredStart||'inizio non indicato')+' – '+(r.declaredEnd||'fine non indicata'),'measurement-meta'));
    if(r.attachmentStatus)row.append(node('p',r.attachmentStatus,'measurement-meta'));
    if(r.archived)row.append(node('p','Documento conservato nell’archivio. Presenza nell’indice attuale non confermata.','measurement-meta'));
    row.append(node('p','Validità e disposizioni da verificare nel documento originale.','muted'),link(r.source==='laguna'?'Leggi PDF ufficiale (apre una nuova scheda)':'Consulta documento o scheda ufficiale',r.url));
    renderEvidence(row,r);
    list.append(row);
  }
  if(!records.length)list.append(node('p','Nessun documento corrispondente nell’indice parziale. Non significa che non esistano ordinanze pertinenti.','muted'));
  const sources=el('ordinances-sources');sources.replaceChildren();
  for(const s of data.sources){
    const li=node('li');li.append(link(s.name,s.url),node('span',' · '+s.status+(data.pending?.[s.id]?' · '+data.pending[s.id]+' candidati da verificare':''),'measurement-meta'));
    if(s.archiveCheck){
     const x=s.archiveCheck,checked=Date.parse(x.checkedAt);
     if(Number.isFinite(checked))li.append(node('p','Archivio: '+fmt.format(new Date(checked))+' · '+(x.processed??'—')+' record elaborati · '+(x.failed??'—')+' acquisizioni non riuscite · copertura parziale','measurement-meta'));
    }
    sources.append(li);
  }
  const last=data.lastSuccess===null?'Nessuna acquisizione riuscita.':'Ultima acquisizione indice Laguna: '+fmt.format(new Date(data.lastSuccess));
  el('ordinances-status').textContent=last+' · Copertura parziale.'+(data.archiveStatus?' · '+data.archiveStatus+'.':'');
  el('home-ordinances').textContent=data.records.length?data.records.length+' documenti da verificare · copertura parziale':data.lastSuccess===null?'Fonti parzialmente disponibili':'Nessun risultato acquisito · copertura parziale';
}
async function load(){
  if(flight)return flight;
  const button=el('ordinances-refresh');button.disabled=true;
  el('ordinances-status').textContent='Verifica indice in corso…';
  flight=(async()=>{
    try{
      const response=await fetch('/api/ordinances',{cache:'no-store',signal:AbortSignal.timeout(12000)});
      if(!response.ok)throw Error('Fonte non disponibile');
      const result=await response.json();
      if(!Array.isArray(result.records)||!Array.isArray(result.sources))throw Error('Risposta non valida');
      data=result;render();
    }catch{
      el('ordinances-status').textContent='Consultazione automatica non disponibile. '+(data?'Risultati precedenti conservati. ':'')+'Usa i collegamenti alle fonti ufficiali.';
      el('home-ordinances').textContent='Aggiornamento non disponibile';
    }finally{button.disabled=false;flight=null;}
  })();
  return flight;
}
export function activateOrdinances(){
  if(!initialized){
    el('ordinances-refresh').addEventListener('click',load);
    el('ordinances-query').addEventListener('input',render);
    el('ordinances-source').addEventListener('change',render);
    el('ordinances-period').addEventListener('change',render);
    initialized=true;
  }
  return load();
}
