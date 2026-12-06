// Explicit safe destination, independent of the number of index anchors visited.
const link=document.getElementById('legal-return');
fetch('/api/auth/me',{cache:'no-store'}).then(r=>{
 if(!r.ok||!link)return;
 let destination='/';
 try{
  const ref=new URL(document.referrer);
  if(ref.origin===location.origin){
   if(ref.pathname==='/'||ref.pathname==='/index.html'){
    const view=ref.searchParams.get('view');
    if(['marea','flotta','orari','turni','visibilita','cambi'].includes(view))destination='/?view='+encodeURIComponent(view);
   }else if(ref.pathname==='/ordinanze')destination='/ordinanze'+(ref.searchParams.get('from')==='orari'?'?from=orari':'');
  }
 }catch{}
 link.textContent='Torna all’app';link.href=destination;
 link.addEventListener('click',event=>{event.preventDefault();location.replace(destination);});
}).catch(()=>{});
