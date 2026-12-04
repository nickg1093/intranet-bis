import {declaredGroup,groupLabels,localDay} from './ordinances-periods.js?v=3';
import {selectRecords,availableZones,zonesOf,resultCounts,analysisOf,displayNumber,searchCoverage,textMatches,relatedOrdinances} from './ordinances-consultation.js?v=3';
let initialized=false,flight=null,data=null,visibleLimit=20,loadState='idle';
const expanded=new Set();
const el=id=>document.getElementById(id);
function node(tag,text,className){
  const n=document.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n;
}
function svg(id){
 const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('class','ic sm');s.setAttribute('aria-hidden','true');
 const u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href','/icons/sprite.svg#i-'+id);s.append(u);return s;
}
function meta(text,id='list'){const p=node('p',null,'ordinances-meta');p.append(svg(id),node('span',text));return p}
function link(text,url){
  const a=node('a',text);try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||!['www.autoritalaguna.it','www.comune.venezia.it','www.guardiacostiera.gov.it','trasparenza.mit.gov.it'].includes(u.hostname))return node('span',text);a.href=u.href;}catch{return node('span',text)}
  a.target='_blank';a.rel='noopener noreferrer';return a;
}
const fmt=new Intl.DateTimeFormat('it-IT',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Europe/Rome'});
const names={laguna:'Autorità per la Laguna',comune:'Comune di Venezia',capitaneria:'Capitaneria di Porto',provveditorato:'Provveditorato OO.PP.'};
const date=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)?s.split('-').reverse().join('/'):s;
function renderRelated(row,related){
 if(!related?.incoming?.length&&!related?.outgoing?.length)return;
 const d=node('details',null,'meteo-sources-details ordinances-evidence');
 const summary=node('summary');summary.append(svg('list'),node('span','Ordinanze collegate · effetti da verificare'),svg('chevron-down'));d.append(summary);
 for(const [label,items] of [['Provvedimenti successivi che citano questo atto',related.incoming],['Altri atti richiamati',related.outgoing]]){
  if(!items.length)continue;
  d.append(node('p',label,'measurement-meta'));
  for(const item of items.slice(0,20)){
   const p=node('p',null,'measurement-meta');
   p.append(link('Ordinanza '+displayNumber(item.record),item.record.url),document.createTextNode(' · '+item.ref.action+(item.previous?' · analisi precedente':'')+' · '+(item.record.published||'data non disponibile')+' · '+item.record.description));d.append(p);
  }
 }
 row.append(d);
}
function renderEvidence(row,r){
 const a=r.analysis||r.previousAnalysis;
 if(!a)return;
 const d=node('details',null,'meteo-sources-details ordinances-evidence');
 d.open=expanded.has(r.id);d.addEventListener('toggle',()=>{if(d.open)expanded.add(r.id);else expanded.delete(r.id)});
 const summary=node('summary');summary.append(svg('list'),node('span','Estratti e periodi rilevati'),svg('chevron-down'));d.append(summary);
 if(!r.analysis&&r.previousAnalysis){const checked=Date.parse(r.previousCheckedAt);d.append(node('p','Analisi precedente'+(Number.isFinite(checked)?': '+fmt.format(new Date(checked)):'')+'. Il PDF pubblicato potrebbe essere cambiato.','measurement-meta'));}
 if(a.zones?.length)d.append(node('p','Zone citate: '+a.zones.join(', ')));
 for(const p of a.operativePeriods??a.periods??[])d.append(node('p','Periodo rilevato: '+date(p.start)+' – '+date(p.end)+' (validità da verificare)','measurement-meta'));
 for(const e of a.commencementEvidence||[])d.append(node('p','Decorrenza rilevata: '+date(e.start)+' · '+(e.page?'Pag. '+e.page+' · ':'')+e.text+' · termine non indicato','measurement-meta'));
 for(const e of a.dateEvidence||[])d.append(node('p',(e.attachment?e.attachment+' · ':'')+(e.page?'Pag. '+e.page:'Titolo')+' · '+e.confidence+' · '+e.text,'measurement-meta'));
 for(const h of a.hours||[])d.append(node('p','Fascia oraria citata: '+h.start+' – '+h.end+(h.overnight?' (oltre mezzanotte)':'')+' · '+(h.page?'pag. '+h.page:'titolo')+' · '+h.text,'measurement-meta'));
 for(const ref of a.references||[])d.append(node('p','Riferimento ad altra ordinanza: '+ref.number+' · '+ref.action+' · '+(ref.page?'pag. '+ref.page:'titolo')+' · '+ref.text+' (effetto da verificare)','measurement-meta'));
 for(const e of a.evidence||[])d.append(node('p','Pag. '+e.page+' · '+e.text+(e.truncated?' […]':'')));
 row.append(d);
}
function render(){
  if(!data)return;
  const source=el('ordinances-source').value,query=el('ordinances-query').value,zone=el('ordinances-zone').value,sort=el('ordinances-sort').value;
  const day=localDay(),period=el('ordinances-period').value;
  const options={source,query,zone,sort,day};
  const counts=resultCounts(selectRecords(data.records,options),day);
  for(const tab of document.querySelectorAll('[data-period]')){
   tab.setAttribute('aria-pressed',String(tab.dataset.period===period));
   tab.querySelector('[data-count]').textContent='('+counts[tab.dataset.period]+')';
  }
  const records=selectRecords(data.records,{...options,period});
  const list=el('ordinances-list');list.replaceChildren();const relations=relatedOrdinances(data.records);
  for(const r of records.slice(0,visibleLimit)){
    const row=node('article',null,'surface ordinances-item');
    const heading=node('h3');heading.append(svg('list'),node('span','Ordinanza '+displayNumber(r)));
    row.append(heading,meta(names[r.source]||r.source,'shield'),node('p',r.description));
    if(r.coverage==='da verificare')row.append(meta('Pertinenza geografica o tematica da verificare','alert'));
    if(r.relevance==='riferimento alla linea')row.append(meta('Riferimento al servizio di linea rilevato','ship'));
    if(r.luogo)row.append(meta(r.luogo,'map'));
    const group=declaredGroup(r,day);row.append(meta(group==='unknown'&&r.analysis?.openEnded?'Termine non determinato nel testo':groupLabels[group],'calendar'));
    if(r.analysis?.dateStatus)row.append(node('p',r.analysis.dateStatus,'measurement-meta'));
    if(group==='unknown')for(const e of r.analysis?.commencementEvidence||[])row.append(meta('Decorrenza: '+date(e.start)+' · termine non indicato','calendar'));
    if(!r.analysis&&r.previousAnalysis&&group!=='unknown')row.append(meta('Periodo della copia PDF precedentemente acquisita','clock'));
    if(r.textStatus==='testo indicizzato')row.append(meta('Testo indicizzato · '+(r.pageCount||r.textPages?.length||0)+' pagine','list'));
    else row.append(meta(r.textPages?.length?'Testo parziale o scansione':r.previousTextPages?.length?'Testo di revisione precedente':'Testo PDF non ancora acquisito','alert'));
    const ocrPages=(r.textPages?.length?r.textPages:r.previousTextPages||[]).filter(p=>p.method==='ocr').length;
    if(ocrPages)row.append(meta('OCR su '+ocrPages+' pagine · verificare il testo originale','alert'));
    for(const match of textMatches(r,query))row.append(node('p','Riscontro '+(match.previous?'precedente · ':'')+(match.method==='ocr'?'OCR · ':'')+(match.attachment?match.attachment+' · ':'')+'pag. '+match.page+' · …'+match.text+'…','measurement-meta'));
    if(zonesOf(r).length){const z=node('div',null,'ordinances-zones');for(const zone of zonesOf(r))z.append(node('span',zone,'ordinances-zone'));row.append(z);}
    if(r.extraction||r.previousExtraction)row.append(node('p',(r.extraction||'Analisi precedente: '+r.previousExtraction),'measurement-meta'));
    if(r.published)row.append(node('p','Pubblicazione: '+r.published,'measurement-meta'));
    if(r.declaredStart||r.declaredEnd)row.append(node('p','Date dichiarate nella scheda: '+(r.declaredStart||'inizio non indicato')+' – '+(r.declaredEnd||'fine non indicata'),'measurement-meta'));
    if(r.attachmentStatus)row.append(node('p',r.attachmentStatus,'measurement-meta'));
    if(r.archived){const checked=Date.parse(r.lastSeen);row.append(meta('Ultimo riscontro nell’archivio'+(Number.isFinite(checked)?': '+fmt.format(new Date(checked)):'')+' · presenza attuale da verificare','clock'));}
    const original=link(r.source==='laguna'||r.attachmentStatus==='collegamento ufficiale al documento'?'Apri PDF ufficiale':r.source==='capitaneria'?'Apri elenco ufficiale':'Apri scheda ufficiale',r.url);original.className='btn btn-secondary btn-sm ordinances-original';original.prepend(svg('external'));const actions=node('div',null,'ordinances-actions');actions.append(original);row.append(actions);
    if(relations.get(r.id)?.incoming.length)row.append(meta('Possibili modifiche, proroghe o revoche successive: consultare gli atti collegati','alert'));
    renderRelated(row,relations.get(r.id));
    renderEvidence(row,r);
    list.append(row);
  }
  if(!records.length){const empty=node('div',null,'ordinances-empty');empty.append(svg('alert'),node('p','Nessun documento acquisito corrisponde ai filtri. La copertura delle fonti non è completa.'));list.append(empty);}
  const coverage=searchCoverage(data.records.filter(r=>source==='all'||r.source===source));
  el('ordinances-search-coverage').textContent=coverage.indexed+' documenti con testo indicizzato su '+coverage.total+' · '+coverage.partial+' parziali o precedenti. '+(coverage.indexed<coverage.total?'La ricerca non può ancora escludere corrispondenze nei PDF mancanti.':'');
  el('ordinances-count').textContent=records.length+' risultati su '+data.records.length+' documenti acquisiti · '+Math.min(records.length,visibleLimit)+' mostrati';
  el('ordinances-more').hidden=records.length<=visibleLimit;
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
  if(loadState==='ready')el('ordinances-status').textContent=last+' · Copertura parziale.'+(data.archiveStatus?' · '+data.archiveStatus+'.':'');

}
async function load(){
  if(flight)return flight;
  const button=el('ordinances-refresh');button.disabled=true;loadState='loading';el('ordinances-list').setAttribute('aria-busy','true');
  el('ordinances-status').textContent='Verifica indice in corso…';
  flight=(async()=>{
    try{
      const response=await fetch('/api/ordinances',{cache:'no-store',signal:AbortSignal.timeout(12000)});
      if(response.status===401){location.replace('/login.html');return;}
      if(response.status===403){loadState='denied';data=null;expanded.clear();el('ordinances-list').replaceChildren();el('ordinances-count').textContent='';el('ordinances-more').hidden=true;for(const e of document.querySelectorAll('[data-count]'))e.textContent='';el('ordinances-status').textContent='Per consultare i dati operativi automatici, verifica la tua scelta nella sezione Privacy della home. Le fonti ufficiali restano consultabili.';return;}
      if(!response.ok)throw Error('Fonte non disponibile');
      const result=await response.json();
      if(!Array.isArray(result.records)||!Array.isArray(result.sources))throw Error('Risposta non valida');
      data=result;loadState='ready';
      const selector=el('ordinances-zone'),selected=selector.value;
      selector.replaceChildren(new Option('Tutte le zone','all'),new Option('Non identificata','unknown'),...availableZones(data.records).map(z=>new Option(z,z)));
      selector.value=[...selector.options].some(o=>o.value===selected)?selected:'all';
      render();
    }catch{
      loadState='error';el('ordinances-status').textContent='Consultazione automatica non disponibile. '+(data?'Risultati precedenti conservati. ':'')+'Usa i collegamenti alle fonti ufficiali.';

    }finally{button.disabled=false;el('ordinances-list').removeAttribute('aria-busy');flight=null;}
  })();
  return flight;
}
export function activateOrdinances(){
  if(!initialized){
    el('ordinances-refresh').addEventListener('click',load);
    const toggle=el('ordinances-filter-toggle'),filters=el('ordinances-filters');toggle.addEventListener('click',()=>{filters.hidden=!filters.hidden;toggle.setAttribute('aria-expanded',String(!filters.hidden))});
    const update=()=>{visibleLimit=20;render()};
    el('ordinances-query').addEventListener('input',update);
    for(const id of ['ordinances-source','ordinances-zone','ordinances-sort','ordinances-period'])el(id).addEventListener('change',update);
    for(const tab of document.querySelectorAll('[data-period]'))tab.addEventListener('click',()=>{el('ordinances-period').value=tab.dataset.period;for(const t of document.querySelectorAll('[data-period]'))t.setAttribute('aria-pressed',String(t===tab));update()});
    el('ordinances-reset').addEventListener('click',()=>{el('ordinances-query').value='';for(const id of ['ordinances-source','ordinances-zone','ordinances-period'])el(id).value='all';el('ordinances-sort').value='priority';for(const t of document.querySelectorAll('[data-period]'))t.setAttribute('aria-pressed',String(t.dataset.period==='all'));update()});
    el('ordinances-more').addEventListener('click',()=>{visibleLimit+=20;render()});
    initialized=true;
  }
  return load();
}
