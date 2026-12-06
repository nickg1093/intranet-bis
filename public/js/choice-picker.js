// Shared, inline choice control, based on the PWA vessel-suggestions pattern.
// The hidden select holds stable values; no native select popup or extra modal.
const instances=new Map();
let active=null;
const el=(tag,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;return n;};
function close(focus=false){if(!active)return;const p=active;active=null;p.panel.hidden=true;p.trigger.setAttribute('aria-expanded','false');if(focus)p.trigger.focus();}
document.addEventListener('click',e=>{if(active&&!active.wrap.contains(e.target))close();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&active){e.preventDefault();e.stopImmediatePropagation();close(true);}},true);
export function closeChoicePickers(){close();}
export function syncChoicePicker(id){
 const p=instances.get(id);if(!p)return;
 p.select.required=false;
 p.value.textContent=p.select.selectedOptions[0]?.textContent||'Scegli';
 p.trigger.disabled=p.select.disabled;
 if(active===p)p.render();
}
export function setupChoicePicker(id,{search=false}={}){
 const select=document.getElementById(id);if(instances.has(id))return;
 const label=document.querySelector('label[for="'+id+'"]'),wrap=el('div','shared-choice vessel-search');
 select.before(wrap);wrap.append(select);select.hidden=true;select.tabIndex=-1;
 const trigger=el('button','btn btn-secondary shared-choice-trigger');trigger.type='button';trigger.id=id+'-trigger';
 trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-controls',id+'-choices');if(label){label.id||=id+'-label';label.htmlFor=trigger.id;trigger.setAttribute('aria-labelledby',label.id+' '+trigger.id);}
 const value=el('span','shared-choice-value');
 const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('class','ic sm');icon.setAttribute('aria-hidden','true');
 const use=document.createElementNS(icon.namespaceURI,'use');use.setAttribute('href','/icons/sprite.svg#i-chevron-down');icon.append(use);trigger.append(value,icon);
 const panel=el('div','shared-choice-panel');panel.id=id+'-choices';panel.hidden=true;
 const list=el('div','vessel-suggestions shared-choice-list');list.setAttribute('role','listbox');list.setAttribute('aria-label',label?.textContent||'Scelta');
 let query=null;
 if(search){query=el('input');query.type='search';query.placeholder='Cerca imbarcazione';query.setAttribute('aria-label','Cerca imbarcazione');query.autocomplete='off';panel.append(query);}
 panel.append(list);wrap.append(trigger,panel);
 const p={select,trigger,value,panel,wrap,render};instances.set(id,p);
 function render(){
  list.replaceChildren();let group=null;const filter=query?.value.trim().toLocaleLowerCase('it')||'';
  for(const option of select.options){
   if(!option.value||option.disabled||!option.textContent.toLocaleLowerCase('it').includes(filter))continue;
   const name=option.parentElement.tagName==='OPTGROUP'?option.parentElement.label:'';
   if(name&&name!==group){group=name;const h=el('p','measurement-meta');h.textContent=name;h.setAttribute('aria-hidden','true');list.append(h);}
   const button=el('button','shared-choice-option');button.type='button';button.setAttribute('role','option');button.setAttribute('aria-selected',String(option.selected));button.dataset.value=option.value;button.textContent=option.textContent;
   button.addEventListener('click',()=>{select.value=option.value;close(true);syncChoicePicker(id);select.dispatchEvent(new Event('change',{bubbles:true}));});
   list.append(button);
  }
  if(!list.querySelector('button')){const message=el('p','muted');message.textContent='Nessuna opzione disponibile.';list.append(message);}
 }
 function open(){close();active=p;panel.hidden=false;trigger.setAttribute('aria-expanded','true');if(query)query.value='';render();(query||list.querySelector('[aria-selected="true"]')||list.querySelector('button'))?.focus();}
 trigger.addEventListener('click',()=>active===p?close(true):open());
 trigger.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(active!==p)open();}});
 query?.addEventListener('input',render);
 panel.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  if(e.target===query&&['Home','End'].includes(e.key))return;
  const options=[...list.querySelectorAll('button')];if(!options.length)return;
  e.preventDefault();const i=options.indexOf(document.activeElement);
  const next=e.key==='Home'?0:e.key==='End'?options.length-1:e.key==='ArrowDown'?Math.min(options.length-1,i+1):Math.max(0,i<0?options.length-1:i-1);
  options[next].focus();
 });
 select.addEventListener('change',()=>syncChoicePicker(id));
 syncChoicePicker(id);
}
