import {setupChoicePicker,syncChoicePicker} from './choice-picker.js?v=7';
import {declaredGroup,groupLabels,localDay} from './ordinances-periods.js?v=3';
import {selectRecords,availableZones,zonesOf,resultCounts,analysisOf,displayNumber,searchCoverage,textMatches} from './ordinances-consultation.js?v=3';
let initialized=false,flight=null,data=null,visibleLimit=20,loadState='idle',generation=0,queued=false,debounce=null;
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
const filters=()=>({source:el('ordinances-source').value,query:el('ordinances-query').value.slice(0,180),zone:el('ordinances-zone').value,sort:el('ordinances-sort').value,period:el('ordinances-period').value});
const sameFilters=(a,b)=>a&&b&&['source','query','zone','sort','period'].every(k=>a[k]===b[k]);
const isPartitioned=()=>data?.mode==='partitioned';
function render(){
  if(!data)return;
  const paged=isPartitioned(),active=paged?data.request:filters();
  const {source,query,zone,sort,period}=active;
  const day=paged?data.day:localDay();
  const options={source,query,zone,sort,day};
  const counts=paged?data.counts:resultCounts(selectRecords(data.records,options),day);
  for(const tab of document.querySelectorAll('[data-period]')){
   tab.setAttribute('aria-pressed',String(tab.dataset.period===period));
   tab.querySelector('[data-count]').textContent='('+counts[tab.dataset.period]+')';
  }
  const records=paged?data.records:selectRecords(data.records,{...options,period});
  const list=el('ordinances-list');list.replaceChildren();
  for(const r of (paged?records:records.slice(0,visibleLimit))){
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
    if(r.textStatus==='testo indicizzato')row.append(meta('Testo indicizzato · '+(r.pageCount||r.indexedPageCount||r.textPages?.length||0)+' pagine','list'));
    else row.append(meta((r.textStatus==='testo parziale o scansione'||r.textPages?.length)?'Testo parziale o scansione':r.previousTextPages?.length?'Testo di revisione precedente':'Testo PDF non ancora acquisito','alert'));
    const ocrPages=paged?(r.ocrPageCount||0):(r.textPages?.length?r.textPages:r.previousTextPages||[]).filter(p=>p.method==='ocr').length;
    if(ocrPages)row.append(meta('OCR su '+ocrPages+' pagine · verificare il testo originale','alert'));
    for(const match of (paged?(r.matches||[]):textMatches(r,query)))row.append(node('p','Riscontro '+(match.previous?'precedente · ':'')+(match.method==='ocr'?'OCR · ':'')+(match.attachment?match.attachment+' · ':'')+'pag. '+match.page+' · …'+match.text+'…','measurement-meta'));
    if(zonesOf(r).length){const z=node('div',null,'ordinances-zones');for(const zone of zonesOf(r))z.append(node('span',zone,'ordinances-zone'));row.append(z);}
    if(r.extraction||r.previousExtraction)row.append(node('p',(r.extraction||'Analisi precedente: '+r.previousExtraction),'measurement-meta'));
    if(r.published)row.append(node('p','Pubblicazione: '+r.published,'measurement-meta'));
    if(r.declaredStart||r.declaredEnd)row.append(node('p','Date dichiarate nella scheda: '+(r.declaredStart||'inizio non indicato')+' – '+(r.declaredEnd||'fine non indicata'),'measurement-meta'));
    if(r.attachmentStatus)row.append(node('p',r.attachmentStatus,'measurement-meta'));
    if(r.archived){const checked=Date.parse(r.lastSeen);row.append(meta('Ultimo riscontro nell’archivio'+(Number.isFinite(checked)?': '+fmt.format(new Date(checked)):'')+' · presenza attuale da verificare','clock'));}
    const original=link(r.source==='laguna'||r.attachmentStatus==='collegamento ufficiale al documento'?'Apri PDF ufficiale':r.source==='capitaneria'?'Apri elenco ufficiale':'Apri scheda ufficiale',r.url);original.className='btn btn-secondary btn-sm ordinances-original';original.prepend(svg('external'));const actions=node('div',null,'ordinances-actions');actions.append(original);row.append(actions);
    renderEvidence(row,r);
    list.append(row);
  }
  if(!records.length){const empty=node('div',null,'ordinances-empty');empty.append(svg('alert'),node('p','Nessun documento acquisito corrisponde ai filtri. La copertura delle fonti non è completa.'));list.append(empty);}
  const coverage=paged?data.coverage:searchCoverage(data.records.filter(r=>source==='all'||r.source===source));
  el('ordinances-search-coverage').textContent='Testo indicizzato: '+coverage.indexed+'/'+coverage.total+' · Parziali o precedenti: '+coverage.partial+'. '+(coverage.indexed<coverage.total||coverage.partial?'Possono mancare corrispondenze.':'');
  const total=paged?data.total:records.length,shown=paged?records.length:Math.min(records.length,visibleLimit);
  el('ordinances-count').textContent=total+' risultati su '+(paged?data.currentCount:data.records.length)+' documenti acquisiti · '+shown+' mostrati';
  el('ordinances-more').hidden=total<=shown;
  el('ordinances-more').disabled=loadState==='loading'||(paged&&!sameFilters(active,filters()));
  const sources=el('ordinances-sources');sources.replaceChildren();
  for(const s of data.sources){
    const li=node('li');li.append(link(s.name,s.url),node('span',' · '+s.status+(data.pending?.[s.id]?' · '+data.pending[s.id]+' candidati da verificare':''),'measurement-meta'));
    if(s.archiveCheck){
     const x=s.archiveCheck,checked=Date.parse(x.checkedAt);
     if(Number.isFinite(checked))li.append(node('p','Archivio: '+fmt.format(new Date(checked))+' · '+(x.processed??'—')+' record elaborati · '+(x.failed??'—')+' acquisizioni non riuscite · copertura parziale','measurement-meta'));
    }
    sources.append(li);
  }
  const last=data.lastSuccess===null?'Nessuna acquisizione riuscita.':(paged?'Ultimo aggiornamento archivio: ':'Ultima acquisizione indice Laguna: ')+fmt.format(new Date(data.lastSuccess));
  if(loadState==='ready')el('ordinances-status').textContent=last+(data.archiveStatus?' · '+data.archiveStatus+'.':'');

}
function validatePage(result,request,offset){
 if(!Array.isArray(result.records)||!Array.isArray(result.sources))throw Error('Risposta non valida');
 if(result.mode!=='partitioned')return;
 if(!Number.isSafeInteger(result.total)||result.total<0||result.offset!==offset||result.limit!==20||
    !Number.isSafeInteger(result.currentCount)||result.currentCount<result.total||
    !/^[a-f0-9]{64}$/.test(result.snapshotId||'')||!/^\d{4}-\d{2}-\d{2}$/.test(result.day||'')||
    !result.counts||!result.coverage||!Array.isArray(result.zones)||
    result.records.length!==Math.min(20,Math.max(0,result.total-offset)))throw Error('Pagina non valida');
 for(const k of ['all','today','future','past','unknown'])if(!Number.isSafeInteger(result.counts[k])||result.counts[k]<0)throw Error('Conteggi non validi');
 if(result.counts.all!==result.counts.today+result.counts.future+result.counts.past+result.counts.unknown||
    result.total!==result.counts[request.period])throw Error('Conteggi incoerenti');
 if(new Set(result.records.map(r=>r.id)).size!==result.records.length)throw Error('Documenti duplicati');
}
function updateZones(result){
 const selector=el('ordinances-zone'),selected=selector.value;
 const values=result.mode==='partitioned'?result.zones:availableZones(result.records);
 const zones=[...new Set([...values,...(selected!=='all'&&selected!=='unknown'?[selected]:[])])].sort((a,b)=>a.localeCompare(b,'it'));
 selector.replaceChildren(new Option('Tutte le zone','all'),new Option('Non identificata','unknown'),...zones.map(z=>new Option(z,z)));
 selector.value=selected;syncChoicePicker('ordinances-zone');
}
function clearDenied(){
 loadState='denied';data=null;expanded.clear();queued=false;
 el('ordinances-list').replaceChildren();el('ordinances-count').textContent='';
 el('ordinances-search-coverage').textContent='Consultazione non autorizzata.';
 el('ordinances-more').hidden=true;
 for(const e of document.querySelectorAll('[data-count]'))e.textContent='';
 el('ordinances-status').textContent='Per consultare i dati operativi automatici, verifica la tua scelta nella sezione Privacy della home. Le fonti ufficiali restano consultabili.';
}
function markLoading(){
 loadState='loading';el('ordinances-list').setAttribute('aria-busy','true');
 el('ordinances-more').disabled=true;
 el('ordinances-status').textContent='Ricerca archivio in corso…'+(data?' Risultati precedenti mostrati in attesa dell’aggiornamento.':'');
}
function load({append=false}={}){
 clearTimeout(debounce);debounce=null;
 if(flight){if(!append){queued=true;generation++;markLoading()}return flight}
 const request=filters(),prior=data;
 if(append&&(!isPartitioned()||!sameFilters(prior.request,request)||prior.records.length>=prior.total))return Promise.resolve();
 const offset=append?prior.records.length:0;
 const ticket=++generation;
 const button=el('ordinances-refresh');button.disabled=true;markLoading();
 const params=new URLSearchParams({view:'search',...request,offset:String(offset),limit:'20'});
 if(append){params.set('snapshot',prior.snapshotId);params.set('day',prior.day)}
 flight=(async()=>{
  try{
   const response=await fetch('/api/ordinances?'+params,{cache:'no-store',signal:AbortSignal.timeout(45000)});
   if(response.status===401){queued=false;clearDenied();location.replace('/login.html');return}
   if(response.status===403){clearDenied();return}
   // If filters changed during a request, ignore its results, even on error.
   if(ticket!==generation)return;
   if(response.status===409&&append){queued=true;return}
   if(!response.ok)throw Error('Fonte non disponibile');
   const result=await response.json();
   if(ticket!==generation)return;
   validatePage(result,request,offset);
   if(append){
    if(result.mode!=='partitioned'||result.snapshotId!==prior.snapshotId||result.day!==prior.day||result.total!==prior.total)throw Error('Archivio cambiato');
    const ids=new Set(prior.records.map(r=>r.id));if(result.records.some(r=>ids.has(r.id)))throw Error('Pagina sovrapposta');
    data={...result,records:[...prior.records,...result.records],request};
   }else{data={...result,request};visibleLimit=20}
   loadState='ready';updateZones(data);render();
  }catch{
   if(ticket!==generation)return;
   loadState='error';el('ordinances-status').textContent='Consultazione automatica non disponibile. '+(data?'Risultati precedenti conservati. ':'')+'Usa i collegamenti alle fonti ufficiali.';
  }finally{
   flight=null;button.disabled=false;
   if(queued){queued=false;void load()}
   else{el('ordinances-list').removeAttribute('aria-busy');el('ordinances-more').disabled=isPartitioned()&&!sameFilters(data.request,filters())}
  }
 })();
 return flight;
}
function changeFilters({debounced=false}={}){
 visibleLimit=20;
 if(!isPartitioned()&&!flight&&data){render();return}
 generation++;markLoading();
 clearTimeout(debounce);
 if(flight){queued=true;return}
 if(debounced){debounce=setTimeout(()=>void load(),350)}
 else void load();
}
export function activateOrdinances(){
  if(!initialized){
    for(const id of ['ordinances-source','ordinances-zone','ordinances-sort'])setupChoicePicker(id);
    el('ordinances-refresh').addEventListener('click',()=>void load());
    const toggle=el('ordinances-filter-toggle'),filters=el('ordinances-filters');toggle.addEventListener('click',()=>{filters.hidden=!filters.hidden;toggle.setAttribute('aria-expanded',String(!filters.hidden))});
    const update=()=>changeFilters();
    el('ordinances-query').addEventListener('input',()=>changeFilters({debounced:true}));
    for(const id of ['ordinances-source','ordinances-zone','ordinances-sort','ordinances-period'])el(id).addEventListener('change',update);
    for(const tab of document.querySelectorAll('[data-period]'))tab.addEventListener('click',()=>{el('ordinances-period').value=tab.dataset.period;for(const t of document.querySelectorAll('[data-period]'))t.setAttribute('aria-pressed',String(t===tab));update()});
    el('ordinances-reset').addEventListener('click',()=>{el('ordinances-query').value='';for(const id of ['ordinances-source','ordinances-zone','ordinances-period'])el(id).value='all';el('ordinances-sort').value='priority';for(const id of ['ordinances-source','ordinances-zone','ordinances-sort'])syncChoicePicker(id);for(const t of document.querySelectorAll('[data-period]'))t.setAttribute('aria-pressed',String(t.dataset.period==='all'));update()});
    el('ordinances-more').addEventListener('click',()=>{if(isPartitioned())void load({append:true});else{visibleLimit+=20;render()}});
    initialized=true;
  }
  return load();
}
