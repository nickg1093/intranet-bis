// Shared anchored choice control, based on the PWA vessel-suggestions pattern.
// The hidden select holds stable values; no native select popup or extra modal.
const instances=new Map();
let active=null,closing=null,queued=null,serial=0;
const key='aliChoice';
const el=(tag,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;return n;};
const focus=n=>n?.focus({preventScroll:true});
function rememberScroll(p){const nodes=[];for(let n=p.trigger.parentElement;n;n=n.parentElement){if(n.scrollHeight>n.clientHeight||n.scrollWidth>n.clientWidth)nodes.push([n,n.scrollLeft,n.scrollTop]);}return {nodes,x:window.scrollX,y:window.scrollY};}
function restoreScroll(s){if(!s)return;for(const [n,x,y] of s.nodes){if(n.scrollLeft!==x)n.scrollLeft=x;if(n.scrollTop!==y)n.scrollTop=y;}if(window.scrollX!==s.x||window.scrollY!==s.y)window.scrollTo({left:s.x,top:s.y,behavior:'instant'});}
function revealOption(p,n){
 focus(n);
 if(!n||!p.list.contains(n))return;
 const a=n.getBoundingClientRect(),b=p.list.getBoundingClientRect();
 if(a.top<b.top)p.list.scrollTop+=a.top-b.top;
 else if(a.bottom>b.bottom)p.list.scrollTop+=a.bottom-b.bottom;
}
function position(p){
 if(active!==p)return;
 const viewport=window.visualViewport;
 const vx=viewport?.offsetLeft||0,vy=viewport?.offsetTop||0;
 const vw=viewport?.width||innerWidth,vh=viewport?.height||innerHeight;
 const d=p.trigger.closest('dialog[open],.swap-sheet-dialog[role=dialog],.modal-body[role=dialog],.modal-body[role=alertdialog]'),dr=d?.getBoundingClientRect();
 const r=p.trigger.getBoundingClientRect(),gap=4,pad=6;
 const left=Math.max(vx+pad,dr?dr.left+d.clientLeft+pad:-Infinity);
 const right=Math.min(vx+vw-pad,dr?dr.left+d.clientLeft+d.clientWidth-pad:Infinity);
 const top=Math.max(vy+pad,dr?dr.top+d.clientTop+pad:-Infinity);
 const bottom=Math.min(vy+vh-pad,dr?dr.top+d.clientTop+d.clientHeight-pad:Infinity);
 const header=d?.querySelector('.modal-header'),hr=header?.getBoundingClientRect();
 const usableTop=hr&&getComputedStyle(header).position==='sticky'&&hr.top<=top+12?Math.max(top,hr.bottom+gap):top;
 const w=Math.min(r.width,right-left);
 if(w<=0||bottom<=usableTop){p.panel.style.visibility='hidden';return;}
 // Use actual available space after visual viewport changes (mobile keyboard).
 const below=Math.max(0,bottom-Math.max(usableTop,r.bottom+gap));
 const above=Math.max(0,Math.min(bottom,r.top-gap)-usableTop);
 p.panel.style.width=w+'px';
 p.panel.style.left=Math.max(left,Math.min(r.left,right-w))+'px';
 p.panel.style.maxHeight='none';
 const desired=Math.min(p.panel.scrollHeight,340+(p.query?p.query.getBoundingClientRect().height+12:0));
 const down=below>=desired||below>=above;
 const available=down?below:above;
 // When the keyboard covers the anchor, pin the same menu to the nearest
 // visible edge, not to an offscreen coordinate. The editor never scrolls.
 const keyboardReduced=viewport&&viewport.height<innerHeight-80;
 const minimum=(p.query?p.query.getBoundingClientRect().height+12:0)+58;
 const room=keyboardReduced&&available<minimum?bottom-usableTop:available>0?available:bottom-usableTop;
 p.panel.style.maxHeight=Math.max(0,Math.min(room,desired))+'px';
 const height=p.panel.getBoundingClientRect().height;
 const y=down?Math.max(usableTop,Math.min(r.bottom+gap,bottom-height)):Math.max(usableTop,Math.min(r.top-gap-height,bottom-height));
 p.panel.style.top=y+'px';
 p.panel.dataset.placement=down?'below':'above';
 p.panel.style.visibility='';
}
function hide(p,restore=false){
 if(active===p)active=null;
 const scroll=rememberScroll(p);p.panel.hidden=true;p.panel.remove();p.trigger.setAttribute('aria-expanded','false');
 if(restore)focus(p.trigger);restoreScroll(scroll);
}
function close(restore=false){
 if(!active)return false;
 const p=active;p.closeScroll=rememberScroll(p);hide(p,restore);
 if(history.state?.[key]===p.token){closing=p;history.back();}
 return true;
}
if(history.state?.[key]){const s={...history.state};delete s[key];history.replaceState(s,'',location.href);}
window.addEventListener('popstate',e=>{
 const p=active||closing;
 if(p){
  if(active)p.closeScroll=rememberScroll(p);
  const same=location.href===p.url&&(e.state?.aliDetail??null)===(p.base?.aliDetail??null)&&(e.state?.view??null)===(p.base?.view??null);
  if(active)hide(active,true);
  const saved=p.closeScroll;closing=null;
  if(same){
   e.stopImmediatePropagation();restoreScroll(saved);history.scrollRestoration=p.restoration||'auto';
   const next=queued;queued=null;if(next&&next.trigger.getClientRects().length)next.open();
   return;
  }
  queued=null;history.scrollRestoration=p.restoration||'auto';
 }
 if(e.state?.[key]){const s={...e.state};delete s[key];history.replaceState(s,'',location.href);e.stopImmediatePropagation();}
},true);
document.addEventListener('click',e=>{
 if(active&&!active.wrap.contains(e.target)&&!active.panel.contains(e.target)){e.preventDefault();e.stopImmediatePropagation();close(true);}
},true);
document.addEventListener('keydown',e=>{if(!active)return;if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close(true);}else if(e.key==='Tab'&&active.panel.contains(document.activeElement)){close(true);}},true);
document.addEventListener('cancel',e=>{if(active){e.preventDefault();e.stopImmediatePropagation();close(true);}},true);
document.addEventListener('scroll',e=>{if(active&&!active.panel.contains(e.target))position(active);},true);
window.addEventListener('resize',()=>{if(active)position(active);});
window.visualViewport?.addEventListener('resize',()=>{if(active)position(active);});
window.visualViewport?.addEventListener('scroll',()=>{if(active)position(active);});
export function closeChoicePickers(){if(active){const p=active;hide(p);history.scrollRestoration=p.restoration||'auto';if(history.state?.[key]===p.token){const s={...history.state};delete s[key];history.replaceState(s,'',location.href);}}queued=null;}
export function syncChoicePicker(id){
 const p=instances.get(id);if(!p)return;
 p.trigger.setAttribute('aria-required',String(p.select.required));
 p.trigger.setAttribute('aria-invalid',String(!p.select.validity.valid));
 p.value.textContent=p.select.selectedOptions[0]?.textContent||'Scegli';
 p.trigger.disabled=p.select.disabled;
 if(active===p){p.render();position(p);}
}
export function setupChoicePicker(id,{search=false,allowEmpty=false}={}){
 const select=document.getElementById(id);if(!select)return;const prior=instances.get(id);if(prior?.select===select)return;if(prior){if(active===prior)closeChoicePickers();prior.panel.remove();instances.delete(id);}
 const label=document.querySelector('label[for="'+id+'"]'),wrap=el('div','shared-choice vessel-search');
 select.before(wrap);wrap.append(select);select.hidden=true;select.tabIndex=-1;
 const trigger=el('button','btn btn-secondary shared-choice-trigger');trigger.type='button';trigger.id=id+'-trigger';
 trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-controls',id+'-choices');trigger.setAttribute('aria-haspopup','listbox');if(select.hasAttribute('aria-describedby'))trigger.setAttribute('aria-describedby',select.getAttribute('aria-describedby'));if(label){label.id||=id+'-label';label.htmlFor=trigger.id;trigger.setAttribute('aria-labelledby',label.id+' '+trigger.id);}
 const value=el('span','shared-choice-value');
 const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('class','ic sm');icon.setAttribute('aria-hidden','true');
 const use=document.createElementNS(icon.namespaceURI,'use');use.setAttribute('href','/icons/sprite.svg#i-chevron-down');icon.append(use);trigger.append(value,icon);
 const panel=el('div','shared-choice-panel field');panel.id=id+'-choices';panel.hidden=true;
 const list=el('div','vessel-suggestions shared-choice-list');list.setAttribute('role','listbox');list.setAttribute('aria-label',label?.textContent||'Scelta');
 let query=null;
 if(search){query=el('input');query.type='search';query.placeholder='Cerca imbarcazione';query.setAttribute('aria-label','Cerca imbarcazione');query.autocomplete='off';panel.append(query);}
 panel.append(list);wrap.append(trigger);
 const p={select,trigger,value,panel,wrap,render,list,query,open};instances.set(id,p);
 function render(){
  list.replaceChildren();let group=null;const filter=query?.value.trim().toLocaleLowerCase('it')||'';
  for(const option of select.options){
   if((!option.value&&!allowEmpty)||option.disabled||!option.textContent.toLocaleLowerCase('it').includes(filter))continue;
   const name=option.parentElement.tagName==='OPTGROUP'?option.parentElement.label:'';
   if(name&&name!==group){group=name;const h=el('p','measurement-meta');h.textContent=name;h.setAttribute('aria-hidden','true');list.append(h);}
   const button=el('button','shared-choice-option');button.type='button';button.setAttribute('role','option');button.setAttribute('aria-selected',String(option.selected));button.dataset.value=option.value;button.textContent=option.textContent;
   button.addEventListener('click',()=>{select.value=option.value;close(true);syncChoicePicker(id);select.dispatchEvent(new Event('change',{bubbles:true}));});
   list.append(button);
  }
  if(!list.querySelector('button')){const message=el('p','muted');message.textContent='Nessuna opzione disponibile.';list.append(message);}
 }
 function open(){
  if(closing){queued=p;return;}
  if(active&&active!==p){queued=p;close();return;}
  if(active===p)return;
  const scroll=rememberScroll(p);
  p.base=history.state;p.url=location.href;p.token='choice-'+(++serial);p.closeScroll=null;p.restoration=history.scrollRestoration;
  history.scrollRestoration='manual';
  history.pushState({...history.state,[key]:p.token},'',location.href);
  active=p;panel.style.visibility='hidden';panel.style.top='0px';panel.style.left='0px';panel.style.width='1px';panel.style.maxHeight='1px';
  (trigger.closest('dialog[open],.swap-sheet-dialog[role=dialog],.modal-body[role=dialog],.modal-body[role=alertdialog]')||document.body).append(panel);panel.hidden=false;trigger.setAttribute('aria-expanded','true');if(query)query.value='';
  render();restoreScroll(scroll);position(p);
  // A tap on the field opens the list without immediately summoning the
  // software keyboard; search remains a separate explicit input.
  revealOption(p,list.querySelector('[aria-selected="true"]')||list.querySelector('button'));restoreScroll(scroll);position(p);
 }
 trigger.addEventListener('click',()=>active===p?close(true):open());
 trigger.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(active!==p)open();}});
 query?.addEventListener('input',()=>{render();position(p);});
 panel.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  if(e.target===query&&['Home','End'].includes(e.key))return;
  const options=[...list.querySelectorAll('button')];if(!options.length)return;
  e.preventDefault();const i=options.indexOf(document.activeElement);
  const next=e.key==='Home'?0:e.key==='End'?options.length-1:e.key==='ArrowDown'?Math.min(options.length-1,i+1):Math.max(0,i<0?options.length-1:i-1);
  revealOption(p,options[next]);
 });
 select.addEventListener('invalid',e=>{e.preventDefault();trigger.setAttribute('aria-invalid','true');trigger.focus({preventScroll:true});open();});
 select.addEventListener('change',()=>syncChoicePicker(id));
 new MutationObserver(()=>{if(instances.get(id)===p)syncChoicePicker(id);}).observe(select,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','label','selected','required']});
 syncChoicePicker(id);
}
