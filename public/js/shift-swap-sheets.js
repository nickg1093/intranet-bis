// Shared, transient dialog for Cambio turno. Static fields are moved, never cloned.
export function createSwapSheets({node,svg,closeMenus,isActive}){
 const stack=[];let serial=0;
 const active=()=>stack.length>0;
 function inert(el,value,record){if(!el)return;record.push([el,el.inert]);el.inert=value;}
 function close(focus=true){
  const entry=stack.pop();if(!entry)return;
  closeMenus();for(const {anchor,control} of entry.footerMounts)anchor.replaceWith(control);entry.overlay.remove();if(entry.anchor){entry.anchor.replaceWith(entry.content);entry.content.hidden=entry.wasHidden;}
  for(const [el,value] of entry.inert)el.inert=value;
  if(focus&&isActive())requestAnimationFrame(()=>{if(!entry.origin?.isConnected||entry.origin.disabled||!entry.origin.getClientRects().length)return;if(stack.at(-1)&&!stack.at(-1).overlay.contains(entry.origin))return;entry.origin.focus({preventScroll:true});});
 }
 function closeAll(focus=true){while(stack.length)close(focus&&stack.length===1);}
 function open(title,content,{mount=false,origin=document.activeElement,focus=null,footerActions=[]}={}){
  if(!isActive())return;
  closeMenus();
  const overlay=node('div',null,'modal-overlay swap-page swap-sheet-overlay'),dialog=node('section',null,'modal-body surface shift-review-dialog swap-sheet-dialog'),header=node('header',null,'modal-header'),heading=node('h2',title),closeButton=node('button',null,'ibtn swap-icon-action'),body=node('div',null,'swap-sheet-content'),footer=node('div',null,'shift-form-actions swap-sheet-footer'),done=node('button','Chiudi','btn btn-primary');
  const id='swap-sheet-title-'+(++serial);heading.id=id;heading.tabIndex=-1;dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby',id);closeButton.type=done.type='button';closeButton.setAttribute('aria-label','Chiudi '+title.toLocaleLowerCase('it-IT'));closeButton.append(svg('close'));header.append(heading,closeButton);footer.append(done);
  const entry={overlay,dialog,origin,content,anchor:null,wasHidden:content.hidden,inert:[],footerMounts:[]};
  if(mount){entry.anchor=document.createComment('swap-sheet');content.before(entry.anchor);content.hidden=false;}
  for(const control of footerActions){if(!control||!content.contains(control))continue;const anchor=document.createComment('swap-sheet-action');control.before(anchor);entry.footerMounts.push({anchor,control});footer.insertBefore(control,done);}
  if(entry.footerMounts.length)footer.classList.add('swap-sheet-footer-actions');
  body.append(content);dialog.append(header,body,footer);overlay.append(dialog);
  const previous=stack.at(-1);if(previous)inert(previous.overlay,true,entry.inert);else{inert(document.getElementById('swap-view'),true,entry.inert);for(const id of ['swap-review-modal','swap-calendar-modal']){const el=document.getElementById(id);if(el&&!el.hidden)inert(el,true,entry.inert);}}
  stack.push(entry);document.body.append(overlay);
  closeButton.addEventListener('click',()=>close());done.addEventListener('click',()=>close());
  (focus||heading).focus({preventScroll:true});
 }
 document.addEventListener('keydown',e=>{
  const entry=stack.at(-1);if(!entry||e.defaultPrevented||document.querySelector('.ui-confirm'))return;
  if(e.key==='Escape'){
   // Let the existing date/time picker and custom select close first.
   if(entry.dialog.querySelector('.shift-picker-popup:not([hidden]),.shared-choice-panel:not([hidden]),.shift-code-options:not([hidden])')){closeMenus();e.preventDefault();e.stopImmediatePropagation();return;}
   e.preventDefault();e.stopImmediatePropagation();close();return;
  }
  if(e.key!=='Tab')return;
  const items=[...entry.dialog.querySelectorAll('button:not(:disabled),input:not(:disabled):not([type=hidden]),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')].filter(el=>el.getClientRects().length&&el.tabIndex>=0);
  if(!items.length){e.preventDefault();entry.dialog.querySelector('h2')?.focus();return;}
  const index=items.indexOf(document.activeElement);
  if(e.shiftKey&&index<=0){e.preventDefault();items.at(-1).focus();}else if(!e.shiftKey&&(index<0||index===items.length-1)){e.preventDefault();items[0].focus();}
 },true);
 return {open,close,closeAll,active};
}
