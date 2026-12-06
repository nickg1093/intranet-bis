// Session-aware navigation; no personal information stored.
const link=document.getElementById('legal-return');
fetch('/api/auth/me',{cache:'no-store'}).then(r=>{if(!r.ok||!link)return;link.textContent='Torna all’app';link.href='/';link.addEventListener('click',e=>{try{const ref=new URL(document.referrer);if(ref.origin===location.origin&&ref.pathname==='/'&&history.length>1){e.preventDefault();history.back();}}catch{}});}).catch(()=>{});
