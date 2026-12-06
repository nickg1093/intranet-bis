// Verified internal origin; anchor navigation has its own depth, not a blind history.back().
const link=document.getElementById('legal-return');
fetch('/api/auth/me',{cache:'no-store'}).then(r=>{
 if(!r.ok||!link)return;
 let destination='/',verified=false;
 try{
  const ref=new URL(document.referrer);
  if(ref.origin===location.origin){
   if(ref.pathname==='/'||ref.pathname==='/index.html'){
    const view=ref.searchParams.get('view');
    if(['marea','flotta','orari','turni','visibilita','cambi'].includes(view))destination='/?view='+encodeURIComponent(view);
    verified=true;
   }else if(ref.pathname==='/ordinanze'){destination='/ordinanze'+(ref.searchParams.get('from')==='orari'?'?from=orari':'');verified=true;}
  }
 }catch{}
 link.textContent='Torna all’app';link.href=destination;
 const tracked=verified&&new URL(location.href).searchParams.get('return')==='app'&&history.length>1;
 const key='aliLegalDepth';
 if(tracked){
  if(!Number.isInteger(history.state?.[key]))history.replaceState({...history.state,[key]:0},'',location.href);
  document.addEventListener('click',event=>{
   const anchor=event.target.closest('a[href^="#"]');if(!anchor||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   const target=document.getElementById(decodeURIComponent(anchor.hash.slice(1)));if(!target)return;
   event.preventDefault();history.pushState({...history.state,[key]:(history.state?.[key]||0)+1},'',anchor.hash);target.scrollIntoView({block:'start'});
  });
 }
 link.addEventListener('click',event=>{
  event.preventDefault();const depth=history.state?.[key];
  if(tracked&&Number.isInteger(depth)&&depth>=0&&history.length>depth+1){history.go(-(depth+1));return;}
  location.replace(destination);
 });
}).catch(()=>{});
