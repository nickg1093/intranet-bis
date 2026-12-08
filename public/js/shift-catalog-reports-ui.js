import {setupShiftPickers,formatDate,toIsoDate} from './shift-pickers.js?v=4';
import {beginAction,showNotice} from './ui-feedback.js';
const $=id=>document.getElementById('catalog-report-'+id);
const fields=['linea','codice','inizio','fine','ore_retribuite','turno_macchina','pontile_cambio','cavana','attivita','valido_dal','valido_al'];
const dates=new Set(['valido_dal','valido_al']);
let mode='member',selected=null,busy=false,epoch=0,loadSequence=0,returnFocus=null,closePickers=()=>{};
const node=(tag,value,cls)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(cls)n.className=cls;return n;};
async function api(url,body){
 const response=await fetch(url,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||'Operazione non disponibile. Riprova.');return data;
}
function error(message=''){$('error').textContent=message;$('error').hidden=!message;}
function fill(turn={}){
 $('form').reset();error();for(const name of fields)$(name).value=dates.has(name)?formatDate(turn[name]||'')||'':turn[name]||'';
 for(const name of dates)$(name).required=false;
 $('submit').querySelector('span').textContent=mode==='admin'?'Approva e pubblica':'Invia segnalazione';
 $('reject').hidden=mode!=='admin';$('form').hidden=false;
}
function read(){
 const turn={};for(const name of fields){const raw=$(name).value.trim();const value=dates.has(name)?toIsoDate(raw):raw;if(raw&&!value)throw Error('Controlla le date di validità.');turn[name]=value||'';}return turn;
}
function close(){if(busy)return;epoch++;closePickers();$('dialog').close();$('form').reset();$('form').hidden=true;$('list').replaceChildren();selected=null;error();if(mode==='admin')document.getElementById('modal-admin').hidden=false;returnFocus?.focus();returnFocus=null;}
function start(next){returnFocus=document.activeElement;mode=next;selected=null;epoch++;error();if(mode==='admin')document.getElementById('modal-admin').hidden=true;$('status').textContent='';$('form').hidden=true;$('admin').hidden=mode!=='admin';$('title').textContent=mode==='admin'?'Segnalazioni turni':'Segnala turno mancante';if(!$('dialog').open)$('dialog').showModal();}
export function updateCatalogContributionAccess(allowed){
 if(!allowed&&mode==='member'&&$('dialog').open){if(busy){epoch++;$('dialog').close();$('form').reset();$('form').hidden=true;selected=null;closePickers();}else close();}
}
export function openCatalogContribution(turn,date){
 if(busy)return;start('member');fill(turn);$('help').textContent='Completa i dati del turno osservato il '+formatDate(date)+'. Le date di validità e i dettagli sconosciuti possono restare vuoti. Verranno verificati dall’amministratore. Non vengono inviati note, indennità o il tuo calendario.';
 $('linea').focus();
}
function renderReports(items){
 const host=$('list');host.replaceChildren();
 const pending=items.filter(x=>x.status==='pending');
 $('status').textContent=pending.length?pending.length+' segnalazioni da verificare.':'Nessuna segnalazione in attesa.';
 for(const item of pending){const button=node('button',null,'shift-control catalog-report-choice');button.type='button';button.dataset.reportId=String(item.id);button.append(node('strong',item.turn.codice+' · '+item.turn.linea),node('span',item.turn.inizio+'–'+item.turn.fine+' · '+item.turn.ore_retribuite+' retribuite'));button.onclick=()=>{if(busy)return;selected=item.id;fill(item.turn);$('help').textContent='Verifica i dati sul prospetto aziendale. L’approvazione aggiunge soltanto un intervallo non sovrapposto e non modifica i CSV originali. Lascia vuoto «Valido dal» o «Valido al» per non imporre il relativo limite, come nel CSV. Controlla che la validità scelta sia corretta.';$('form').scrollIntoView({block:'start'});$('linea').focus();};host.append(button);}
}
async function loadReports(){
 const generation=epoch,sequence=++loadSequence;$('status').textContent='Caricamento segnalazioni…';$('list').replaceChildren();$('form').hidden=true;selected=null;
 try{const items=await api('/api/admin/catalog/reports');if(epoch!==generation||sequence!==loadSequence||!$('dialog').open)return;if(!Array.isArray(items))throw Error('Risposta non valida.');renderReports(items);}
 catch(e){if(epoch===generation&&sequence===loadSequence)$('status').textContent=e.message;}
}
async function perform(action,button){
 if(busy)return;
 let turn;try{if(action!=='reject'){if(!$('form').reportValidity())return;turn=read();}}catch(e){error(e.message);return;}
 const id=selected,generation=epoch,currentMode=mode;busy=true;const finish=beginAction(button,'Salvataggio…',$('dialog').querySelectorAll('button,input'));error();
 try{
  await api(currentMode==='admin'?'/api/admin/catalog/reports/'+id:'/api/shifts/catalog/reports',currentMode==='admin'?{action,turn}:turn);
  if(generation!==epoch)return;
  document.dispatchEvent(new Event('notificationrefresh'));
  if(currentMode==='admin'){await loadReports();$('status').textContent=(action==='approve'?'Turno approvato. Catalogo aggiornato. ':'Segnalazione rifiutata. ')+$('status').textContent;}
  else {busy=false;close();showNotice('Segnalazione inviata. Il catalogo non è stato modificato.');}
 }catch(e){if(generation===epoch)error(e.message);}
 finally{finish?.();busy=false;}
}
export async function openCatalogReports(id=null){
 if(busy)return;start('admin');await loadReports();
 if(id!==null){const button=[...$('list').querySelectorAll('[data-report-id]')].find(n=>Number(n.dataset.reportId)===id);if(!button){$('status').textContent='Segnalazione già gestita o non disponibile.';return;}button.click();}
}
export function initCatalogReports(){
 closePickers=setupShiftPickers([['catalog-report-inizio','time'],['catalog-report-fine','time'],['catalog-report-ore_retribuite','duration'],['catalog-report-valido_dal','date'],['catalog-report-valido_al','date']]);
 $('close').addEventListener('click',close);$('dialog').addEventListener('cancel',e=>{e.preventDefault();close();});
 document.getElementById('admin-catalog-reports').addEventListener('click',()=>void openCatalogReports());
 $('reload').addEventListener('click',()=>{if(!busy)void loadReports();});
 $('form').addEventListener('submit',e=>{e.preventDefault();void perform(mode==='admin'?'approve':'submit',$('submit'));});
 $('reject').addEventListener('click',()=>void perform('reject',$('reject')));
}
