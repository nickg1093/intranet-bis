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
export function renderTransitPassages(host,{boat,tide,basis,onGraph,headingTag='h3'}) {
  const active = host.contains(document.activeElement) ? document.activeElement.dataset.transitAction : null;
  const rows = el('div','transit-passage-list');
  for (const [key,name] of boatPassages(boat)) {
    const {now,future,threshold} = transitSignals(tide,boat['soglia_'+key]);
    const row = el('section','transit-passage');
    const heading = el('div','transit-passage-heading');
    const nameBlock = el('div');
    nameBlock.append(el(headingTag,'transit-passage-name',name),el('small','measurement-meta',threshold === null ? 'Soglia mancante' : `Soglia marea ${threshold} cm`));
    heading.append(nameBlock);
    if (threshold !== null) {
      const graph = el('button','detail-control','Sul grafico'); graph.type = 'button';
      graph.dataset.transitAction = key;
      graph.setAttribute('aria-label',`Mostra ${name} sul grafico`);
      graph.onclick = () => onGraph(key);
      heading.append(graph);
    }
    row.append(heading);
    for (const [period,state] of [['Adesso',now],['Prossime 2 ore',future]]) {
      const status = el('div','transit-passage-state');
      const label = state.color === 'gray' ? 'Non valutabile' : state.changes ? state.changes[0].label : state.label;
      const signal = signalIcon(state,label); signal.setAttribute('aria-hidden','true');
      const result = el('strong','transit-passage-result');
      result.append(signal,document.createTextNode(label));
      status.append(el('small','measurement-meta',period),result);
      for (const change of state.changes?.slice(1) || []) status.append(el('small','measurement-meta',change.label));
      if (state.partial) status.append(el('small','measurement-meta','Previsione parziale'));
      if (state.color === 'gray' && threshold !== null) status.append(el('small','measurement-meta',state.label));
      row.append(status);
    }
    rows.append(row);
  }
  host.replaceChildren(el('p','measurement-meta',basis),rows,
    el('p','measurement-meta transit-passage-note','La soglia indica il livello di marea di riferimento. Il confronto non costituisce un’autorizzazione al transito.'));
  if(active) [...host.querySelectorAll('button')].find(button=>button.dataset.transitAction===active)?.focus({preventScroll:true});
}
