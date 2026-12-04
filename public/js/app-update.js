import {askConfirm,showNotice,beginAction} from './ui-feedback.js';
import {registerAppWorker,readServerRevision,performAppUpdate} from './app-update-core.js';
const INTERVAL=5*60_000;
let initialized=false,registration=null,registrationTask=null,revision=null,checkedAt=0,checking=false,updating=false,banner,automaticPrompted=false;
function offerUpdate() {
  if(!banner){
    banner=document.createElement('section');banner.className='app-update-banner';banner.setAttribute('role','status');
    const text=document.createElement('p');text.textContent='Nuova versione di ALI Utility disponibile. Salva il lavoro e aggiorna quando vuoi.';
    const button=document.createElement('button');button.type='button';button.className='btn btn-primary';button.textContent='Aggiorna app';button.addEventListener('click',()=>update(button));
    banner.append(text,button);const header=document.querySelector('.top-nav');if(header)header.after(banner);else document.body.append(banner);
  }
  banner.hidden=false;
  showUpdatePopup();
}
function showUpdatePopup() {
  if(automaticPrompted||updating||busy()||document.hidden)return;
  if(document.activeElement?.matches('input,textarea,select,[contenteditable="true"]'))return;
  if([...document.querySelectorAll('.modal-overlay,.privacy-screen,.guide-overlay')].some(node=>!node.hidden&&node.getClientRects().length))return;
  automaticPrompted=true;
  const previous=document.activeElement,overlay=document.createElement('div');overlay.className='modal-overlay ui-confirm app-update-dialog';
  const dialog=document.createElement('section');dialog.className='modal-body surface';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','app-update-title');dialog.setAttribute('aria-describedby','app-update-description');
  const title=document.createElement('h2');title.id='app-update-title';title.className='app-update-title';
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('ic');svg.setAttribute('aria-hidden','true');
  const use=document.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href','/icons/sprite.svg#i-refresh');svg.append(use);title.append(svg,document.createTextNode('Nuova versione pronta'));
  const description=document.createElement('p');description.id='app-update-description';description.textContent='È disponibile un aggiornamento di ALI Utility. Salva prima eventuali testi o modifiche non ancora salvati. L’aggiornamento ricarica questa schermata e mantiene account e dati già salvati.';
  const actions=document.createElement('div');actions.className='ui-confirm-actions';
  const later=document.createElement('button');later.type='button';later.className='btn btn-secondary';later.textContent='Più tardi';
  const apply=document.createElement('button');apply.type='button';apply.className='btn btn-primary';apply.textContent='Aggiorna ora';
  const close=()=>{overlay.remove();if(previous?.isConnected)previous.focus({preventScroll:true});};
  later.addEventListener('click',close);apply.addEventListener('click',()=>{close();void update(banner.querySelector('button'),true);});
  overlay.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
    if(event.key==='Tab'){
      if(event.shiftKey&&document.activeElement===later){event.preventDefault();apply.focus();}
      else if(!event.shiftKey&&document.activeElement===apply){event.preventDefault();later.focus();}
    }
  });
  actions.append(later,apply);dialog.append(title,description,actions);overlay.append(dialog);document.body.append(overlay);later.focus({preventScroll:true});
}
function monitor(worker) {
  if(!worker)return;
  worker.addEventListener('statechange',()=>{if(worker.state==='installed'&&navigator.serviceWorker.controller)offerUpdate();});
}
async function checkRevision() {
  if(document.hidden||checking||updating||Date.now()-checkedAt<INTERVAL)return;
  checking=true;checkedAt=Date.now();
  try {const next=await readServerRevision((...args)=>fetch(...args));if(revision&&next&&next!==revision)offerUpdate();else if(!revision)revision=next;}
  catch { /* Un controllo automatico non interrompe l'attività o le bozze. */ }
  finally {checking=false;}
}
function busy() {return Boolean(document.querySelector('form[aria-busy="true"],button[data-pending="true"]'));}
async function update(button,confirmed=false) {
  if(updating)return;
  if(busy()){showNotice('Attendi che il salvataggio in corso sia terminato prima di aggiornare.','warning');return;}
  updating=true;let finish;
  try {
    if(!confirmed&&!await askConfirm('Aggiornare ALI Utility e ricaricare questa schermata? Salva prima eventuali testi o modifiche non ancora salvati. Account e dati già salvati restano disponibili. Le altre schede non verranno ricaricate.','Aggiorna e ricarica'))return;
    if(busy()){showNotice('È in corso un’operazione. Attendi il completamento e riprova.','warning');return;}
    const controls=[...document.querySelectorAll('[data-app-update]')];finish=beginAction(button,'Aggiornamento…',controls);if(!finish)return;
    try {registration=await registrationTask;}catch {registration=null;}
    await performAppUpdate({fetcher:(...args)=>fetch(...args),serviceWorkers:navigator.serviceWorker,registration,
      documentUrl:location.href,reload:()=>location.reload(),beforeReload:version=>{
        try {sessionStorage.setItem('ali.utility.update-result',JSON.stringify({version,at:Date.now()}));}catch { /* Nessuna persistenza locale obbligatoria. */ }
      }});
  } catch(error){showNotice(error.message||'Aggiornamento non riuscito. Riprova.','error');}
  finally {finish?.();updating=false;}
}
export function initAppUpdates() {
  if(initialized)return;initialized=true;
  document.querySelectorAll('[data-app-update]').forEach(button=>button.addEventListener('click',()=>update(button)));
  try {const previous=JSON.parse(sessionStorage.getItem('ali.utility.update-result')||'null');sessionStorage.removeItem('ali.utility.update-result');if(previous&&Date.now()-previous.at<10*60_000)showNotice('ALI Utility: versione verificata e schermata aggiornata.','success',{context:'update'});}catch { /* Storage disabilitato. */ }
  registrationTask=registerAppWorker(navigator.serviceWorker).then(value=>{
    registration=value;if(!value)return value;
    if(value.waiting)offerUpdate();monitor(value.installing);value.addEventListener('updatefound',()=>monitor(value.installing));return value;
  });
  registrationTask.catch(()=>{});void checkRevision();
  setInterval(checkRevision,INTERVAL);document.addEventListener('visibilitychange',checkRevision);
  // Un avviso rimandato per consensi o digitazione si presenta appena lo spazio è libero.
  setInterval(()=>{if(banner&&!banner.hidden)showUpdatePopup();},30_000);
}
if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initAppUpdates,{once:true});else initAppUpdates();
}
