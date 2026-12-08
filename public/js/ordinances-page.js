import {initDetailDialogs,closeDetailDialog} from './detail-dialog.js?v=2';
import {initHeaderNavigation} from './header-navigation.js?v=2';
import {activateOrdinances} from './ordinances-ui.js?v=9';
import {applyAccountTheme,fetchThemeAccount,saveAccountTheme} from './account-theme.js?v=60';
import {beginAction,showNotice} from './ui-feedback.js';
import {initGuide} from './guide-ui.js?v=7';
initHeaderNavigation();
initDetailDialogs();
for(const id of ['ordinances-back','ordinances-home'])document.getElementById(id).addEventListener('click',event=>{if(closeDetailDialog())event.preventDefault();});
const button=document.getElementById('ordinances-theme');
if(new URLSearchParams(location.search).get('from')==='orari')document.getElementById('ordinances-back').href='/?view=orari';
let account=null,flight=null,saving=false;
initGuide({getAccount:()=>account,context:'ordinanze'});
function syncTheme(){
 const dark=document.documentElement.dataset.theme==='dark';
 button.querySelector('use').setAttribute('href','/icons/sprite.svg#i-moon');
 button.setAttribute('aria-label',dark?'Passa al tema chiaro':'Passa al tema scuro');
}
async function refreshTheme(){
 if(flight||saving||document.hidden)return flight;
 flight=(async()=>{
  try{
   const next=await fetchThemeAccount();
   if(account&&account.id!==next.id){location.reload();return;}
   account=next;applyAccountTheme(next.theme);button.disabled=false;
  }catch(e){if(e.status===401){location.replace('/login.html');return;}button.disabled=!account;}
 })().finally(()=>{flight=null;});
 return flight;
}
button.disabled=true;
button.addEventListener('click',async()=>{
 if(!account||saving)return;
 const finish=beginAction(button);if(!finish)return;saving=true;
 try{
  if(flight)await flight;
  const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
  applyAccountTheme(await saveAccountTheme(account.id,next));
 }catch(e){if(e.status===409)location.reload();else showNotice(e.message,'error');}
 finally{saving=false;finish();syncTheme();}
});
new MutationObserver(syncTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshTheme();});
window.addEventListener('focus',()=>void refreshTheme());
window.addEventListener('online',()=>void refreshTheme());
syncTheme();void refreshTheme();
activateOrdinances().catch(()=>{
 document.getElementById('ordinances-status').textContent='Modulo temporaneamente non disponibile. Consulta le fonti ufficiali.';
});
