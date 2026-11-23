import { boatPassages, transitSignals } from './transit-signals.js';
const NS='http://www.w3.org/2000/svg';
const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=text;return node;};
export function signalIcon(state,label) {
  const svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('class','transit-signal signal-'+state.color);svg.setAttribute('role','img');svg.setAttribute('aria-label',label);
  const title=document.createElementNS(NS,'title');title.textContent=label;
  const ring=document.createElementNS(NS,'circle');ring.setAttribute('cx','12');ring.setAttribute('cy','12');ring.setAttribute('r','10');
  const path=document.createElementNS(NS,'path');
  path.setAttribute('d',state.color==='green'?'M7 12l3 3 7-7':state.color==='red'?'M8 8l8 8m0-8-8 8':state.color==='amber'?'M12 6v7m0 4h.01':'M7 12h10');
  svg.append(title,ring,path);return svg;
}
let legend;
export function initTransitLegend() {
  if (legend) return;
  legend=el('div','modal-overlay');legend.id='modal-transit-legend';legend.hidden=true;
  const dialog=el('section','modal-body surface');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','transit-legend-title');
  const header=el('div','modal-header'),title=el('h2',null,'Come leggere i transiti');title.id='transit-legend-title';
  const close=el('button','ibtn');close.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg>';close.type='button';close.setAttribute('aria-label','Chiudi legenda');close.addEventListener('click',()=>{legend.hidden=true;});header.append(title,close);
  dialog.append(header);
  const list=el('dl','signal-legend');
  for(const [color,name,text] of [
    ['green','Entro soglia','Misura valida sotto soglia; per le prossime due ore serve una previsione completa.'],
    ['red','Oltre soglia','Livello misurato o previsto sopra la soglia del passaggio.'],
    ['amber','Cambio previsto','Superamento o rientro previsto all’ora indicata.'],
    ['gray','Incerto','Soglia, misura o previsione assente, non aggiornata o insufficiente.']]) {
    const row=el('div'),dt=el('dt'),dd=el('dd',null,text);dt.append(signalIcon({color},name),el('strong',null,name));row.append(dt,dd);list.append(row);
  }
  dialog.append(list,el('p','operational-note','La soglia è un livello di marea di riferimento, non l’altezza libera sotto il ponte. Il confronto non è un’autorizzazione alla navigazione: verifica sempre fonti e procedure ufficiali.'));
  legend.append(dialog);document.body.append(legend);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!legend.hidden){event.preventDefault();legend.hidden=true;}});
}
export function renderTransitTable(host,{boat,tide,basis,onGraph}) {
  const focused=host.contains(document.activeElement)?document.activeElement.dataset.transitAction:null;
  initTransitLegend();host.replaceChildren();host.classList.remove('is-empty');
  const table=el('table','transit-table'),caption=el('caption','measurement-meta',basis);
  const head=el('thead'),heading=el('tr');
  for(const text of ['Passaggio','Ora','Prossime 2 ore']) {const th=el('th',null,text);th.scope='col';heading.append(th);}
  head.append(heading);table.append(caption,head);
  const body=el('tbody');
  for(const [key,name] of boatPassages(boat)) {
    const states=transitSignals(tide,boat['soglia_'+key]),row=el('tr'),label=el('th');label.scope='row';
    const graph=el('button','transit-place',name);graph.type='button';graph.dataset.transitAction=key;graph.setAttribute('aria-label','Grafico marea · '+name);graph.title='Mostra soglia e prossime due ore sul grafico';graph.addEventListener('click',()=>onGraph(key));
    label.append(graph,el('small','transit-threshold',states.threshold===null?'Soglia assente':'Soglia '+states.threshold+' cm'));
    row.append(label);
    for(const [period,state] of [['Ora',states.now],['Prossime 2 ore',states.future]]) {
      const cell=el('td'),content=el('span','transit-state');content.title=name+' · '+period+': '+state.label;
      content.append(signalIcon(state,content.title),el('span',null,state.short));cell.append(content);row.append(cell);
    }
    body.append(row);
  }
  table.append(body);host.append(table);
  const foot=el('div','transit-actions'),graph=el('button','text-action','Grafico marea'),help=el('button','text-action','Legenda');
  graph.type=help.type='button';graph.dataset.transitAction='all';help.dataset.transitAction='legend';graph.addEventListener('click',()=>onGraph(null));help.addEventListener('click',()=>{legend.hidden=false;});
  foot.append(graph,help,el('small','muted','Confronto indicativo, non autorizzazione al transito.'));host.append(foot);
  if(focused)[...host.querySelectorAll('button')].find(button=>button.dataset.transitAction===focused)?.focus({preventScroll:true});
}
