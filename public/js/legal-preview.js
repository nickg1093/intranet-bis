// Reusable read-only presentation of the actual legal document.
export function renderLegalPreview(host,html){
 const main=new DOMParser().parseFromString(html,'text/html').querySelector('main');
 if(!main)throw Error('Informativa non disponibile. Riprova.');
 main.querySelectorAll('script,style,iframe,object,embed,form,input,button,a.btn').forEach(n=>n.remove());
 const anchors=new Map();
 for(const n of main.querySelectorAll('*')){
  const id=n.id;for(const attr of [...n.attributes])if(!['href','target','rel'].includes(attr.name))n.removeAttribute(attr.name);
  if(id)anchors.set(id,n);
 }
 for(const a of main.querySelectorAll('a[href]')){
  const href=a.getAttribute('href');
  if(href.startsWith('#'))a.addEventListener('click',e=>{e.preventDefault();anchors.get(href.slice(1))?.scrollIntoView({block:'start'});});
  else {try{const url=new URL(href,location.origin);if(!['https:','mailto:'].includes(url.protocol)&&url.origin!==location.origin)a.removeAttribute('href');else if(url.origin!==location.origin&&url.protocol==='https:'){a.target='_blank';a.rel='noopener noreferrer';}}catch{a.removeAttribute('href');}}
 }
 host.replaceChildren(...main.childNodes);
}
