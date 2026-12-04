let initialized=false,flight=null,data=null;
const el=id=>document.getElementById(id);
function node(tag,text,className){
  const n=document.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n;
}
function link(text,url){
  const a=node('a',text);try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||!['www.autoritalaguna.it','www.comune.venezia.it','www.guardiacostiera.gov.it','trasparenza.mit.gov.it'].includes(u.hostname))return node('span',text);a.href=u.href;}catch{return node('span',text)}
  a.target='_blank';a.rel='noopener noreferrer';return a;
}
const fmt=new Intl.DateTimeFormat('it-IT',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Rome'});
function render(){
  if(!data)return;
  const filter=el('ordinances-source').value,query=el('ordinances-query').value.toLocaleLowerCase('it').trim();
  const records=data.records.filter(r=>(filter==='all'||r.source===filter)&&[r.number,r.description,r.relevance].join(' ').toLocaleLowerCase('it').includes(query));
  const list=el('ordinances-list');list.replaceChildren();
  for(const r of records){
    const row=node('article',null,'meteo-source');
    const heading=node('h3','Ordinanza '+r.number);
    row.append(heading,node('p','Autorità per la Laguna · '+r.relevance,'measurement-meta'),node('p',r.description),node('p','Validità e disposizioni da verificare nel documento originale.','muted'),link('Leggi PDF ufficiale (apre una nuova scheda)',r.url));
    list.append(row);
  }
  if(!records.length)list.append(node('p','Nessun documento corrispondente nell’indice parziale. Non significa che non esistano ordinanze pertinenti.','muted'));
  const sources=el('ordinances-sources');sources.replaceChildren();
  for(const s of data.sources){
    const li=node('li');li.append(link(s.name,s.url),node('span',' · '+s.status,'measurement-meta'));sources.append(li);
  }
  const last=data.lastSuccess===null?'Nessuna acquisizione riuscita.':'Ultima acquisizione indice Laguna: '+fmt.format(new Date(data.lastSuccess));
  el('ordinances-status').textContent=last+' · Copertura parziale.';
  el('home-ordinances').textContent=data.lastSuccess===null?'Fonti parzialmente disponibili':data.records.length+' documenti da verificare · indice parziale';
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
    initialized=true;
  }
  return load();
}
