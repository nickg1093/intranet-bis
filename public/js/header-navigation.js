// Reuse the actual action elements: no duplicated IDs, handlers or state.
export function initHeaderNavigation(root=document.querySelector('.top-nav')){
 if(!root)return ()=>{};
 const leading=root.querySelector('.nav-leading'),actions=root.querySelector('.nav-actions'),more=root.querySelector('.nav-more'),menu=root.querySelector('.nav-more-actions');
 if(!leading||!actions||!more||!menu)return ()=>{};
 const buttons=[...actions.querySelectorAll(':scope > button.ibtn')],summary=more.querySelector('summary');
 const permanentMenu=menu.childElementCount>0,nav=leading.querySelector('.nav-section-actions'),notice=more.querySelector('.nav-overflow-notice');
 let compact=null;
 function sync(){
  const style=getComputedStyle(root),available=root.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
  // All direct actions and the menu keep their real 44px hit areas.
  const navigationWidth=nav&&!nav.hidden?88:0;
  const brand=root.querySelector('.app-brand-icon').getBoundingClientRect().width;
  const visibleCount=buttons.filter(b=>!b.hidden).length;
  const needed=brand+navigationWidth+44*(visibleCount+(permanentMenu?1:0))+16;
  const next=available<needed;
  if(next!==compact){
   const active=document.activeElement,focused=buttons.includes(active);
   if(next){for(const b of [...buttons].reverse())menu.prepend(b);}
   else{for(const b of buttons)actions.insertBefore(b,more);}
   compact=next;root.dataset.compact=String(next);
   // A resize (including viewport screenshot capture) must not dismiss an
   // already opened menu containing permanent actions.
   more.hidden=!permanentMenu&&!next;
   if(more.hidden)more.open=false;
   if(focused)(next&&!more.open?summary:active).focus({preventScroll:true});
  }
  if(notice){
   const badge=menu.querySelector('#notification-count:not([hidden])');
   notice.hidden=!(compact&&badge);notice.textContent=badge?.textContent||'';
   summary.setAttribute('aria-label',compact&&badge?'Altre azioni · '+badge.textContent+' notifiche non lette':'Altre azioni');
  }
 }
 const observer=new ResizeObserver(sync);observer.observe(root);
 // Only observe state-bearing nodes, not our own DOM moves/labels.
 const stateObserver=new MutationObserver(sync);
 for(const b of buttons)stateObserver.observe(b,{attributes:true,attributeFilter:['hidden']});
 const badge=root.querySelector('#notification-count');
 if(badge)stateObserver.observe(badge,{attributes:true,attributeFilter:['hidden'],childList:true});
 document.addEventListener('click',e=>{if(more.open&&(!more.contains(e.target)||e.target.closest('button')))more.open=false;});
 more.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();more.open=false;summary.focus();}});
 sync();return sync;
}
