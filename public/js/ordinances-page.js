import {activateOrdinances} from './ordinances-ui.js';
const button=document.getElementById('ordinances-theme');
function syncTheme(){
 const dark=document.documentElement.dataset.theme==='dark';
 button.querySelector('use').setAttribute('href','/icons/sprite.svg#'+(dark?'i-sun':'i-moon'));
 button.setAttribute('aria-label',dark?'Passa al tema chiaro':'Passa al tema scuro');
}
button.addEventListener('click',()=>{
 const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
 document.documentElement.dataset.theme=next;
 try{localStorage.setItem('intranet.theme',next)}catch{}
 syncTheme();
});
new MutationObserver(syncTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
syncTheme();
activateOrdinances().catch(()=>{
 document.getElementById('ordinances-status').textContent='Modulo temporaneamente non disponibile. Consulta le fonti ufficiali.';
});
