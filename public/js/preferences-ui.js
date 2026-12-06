import { showNotice, beginAction, askConfirm } from './ui-feedback.js';
import { applyShiftColor,openColorDialog,setShiftColorValue } from './shift-colors.js?v=2';
let preferences={home_order:[],colors:[]},flight=null,editing=false,accountId=null,generation=0;
export function setPreferenceAccount(id){if(accountId===id)return;accountId=id;generation++;preferences={home_order:[],colors:[]};void refreshUiPreferences().catch(()=>{});}
function accountHeaders(id=accountId){if(!Number.isSafeInteger(id))throw Error('Account non disponibile.');return {'X-Preference-Account':String(id)};}
const panels=()=>[...document.querySelectorAll('#dashboard > .home-panel')];
const defaultOrder=['marea','visibilita','flotta','orari','turni','cambi','tpl','documenti'];
export const getUiPreferences=()=>preferences;
export async function refreshUiPreferences({afterWrite=false}={}){
  if(accountId===null)return preferences;
  const epoch=generation;
  // A GET started before a successful mutation may carry the old preference.
  if(afterWrite&&flight){await flight.catch(()=>{});if(epoch!==generation)return preferences;}
  if(flight)return flight;
  flight=(async()=>{
    const response=await fetch('/api/preferences',{cache:'no-store',headers:accountHeaders()});
    if(!response.ok)throw Error('Preferenze non disponibili.');
    const next=await response.json();if(epoch!==generation)return preferences;preferences=next;
    if(!editing)applyOrder(preferences.home_order);
    document.dispatchEvent(new Event('uipreferenceschange'));
    renderColorSettings();return preferences;
  })().finally(()=>{flight=null;if(epoch!==generation)void refreshUiPreferences().catch(()=>{});});
  return flight;
}
function applyOrder(order){
  const grid=document.getElementById('dashboard');if(!grid)return;
  const current=panels(),map=new Map(current.map(panel=>[panel.dataset.panelId,panel]));
  for(const key of [...new Set([...(order||[]),...current.map(panel=>panel.dataset.panelId)])])if(map.has(key))grid.append(map.get(key));
  grid.dispatchEvent(new Event('dashboardorderchange'));
}
function renderColorSettings(){
  const host=document.getElementById('color-preferences-list');if(!host)return;
  const focused=document.activeElement,focusKey=focused?.closest('[data-preference-key]')?.dataset.preferenceKey,focusAction=focused?.dataset.preferenceAction;
  host.replaceChildren();
  for(const item of preferences.colors){
    const row=document.createElement('li'),sample=document.createElement('span'),text=document.createElement('span');row.dataset.preferenceKey=item.key;
    sample.className='saved-color-sample';applyShiftColor(sample,item.color);sample.setAttribute('aria-hidden','true');
    const names={rest:'Riposo',comp_rest:'Riposo compensativo',vacation:'Ferie',absence:'Assenza generica',missed_rest:'Mancato riposo'};
    const [type,key]=item.key.split(':');text.textContent=(type==='work'?key:names[key]||key)+' · '+item.color.toUpperCase();
    const edit=document.createElement('button');edit.type='button';edit.className='btn btn-secondary btn-sm';edit.textContent='Modifica';
    edit.dataset.preferenceAction='edit';
    edit.setAttribute('aria-label','Modifica colore '+text.textContent);
    edit.addEventListener('click',()=>{
      const select=document.createElement('select');select.hidden=true;
      // The preference editor uses the same palette and contrast calculation.
      select.append(new Option('Colore',item.color));setShiftColorValue(select,item.color);
      openColorDialog(select,async()=>{
        try{
          const response=await fetch('/api/preferences/colors/'+encodeURIComponent(item.key),{method:'PUT',headers:{'Content-Type':'application/json',...accountHeaders()},body:JSON.stringify({color:select.value})});
          if(!response.ok)throw Error('Colore non salvato.');
          await refreshUiPreferences({afterWrite:true});showNotice('Preferenza aggiornata. I turni esistenti conservano il proprio colore.');
        }catch(error){showNotice(error.message,'error');}
      });
    });
    const reset=document.createElement('button');reset.type='button';reset.className='btn btn-secondary btn-sm';reset.textContent='Ripristina';
    reset.dataset.preferenceAction='reset';
    reset.setAttribute('aria-label','Ripristina colore '+text.textContent);
    reset.addEventListener('click',async()=>{
      const finish=beginAction(reset);if(!finish)return;
      try{
        const response=await fetch('/api/preferences/colors/'+encodeURIComponent(item.key),{method:'DELETE',headers:accountHeaders()});
        if(!response.ok)throw Error('Preferenza non ripristinata.');
        await refreshUiPreferences({afterWrite:true});showNotice('Preferenza ripristinata.');
      }catch(error){showNotice(error.message,'error');}finally{finish();}
    });
    row.append(sample,text,edit,reset);host.append(row);
  }
  if(!host.children.length){const empty=document.createElement('li');empty.textContent='Nessun colore memorizzato. Si aggiorneranno dopo il salvataggio dei turni.';host.append(empty);}
  if(focusKey){const row=[...host.children].find(node=>node.dataset.preferenceKey===focusKey);
    (row?.querySelector('[data-preference-action="'+focusAction+'"]')||document.getElementById('profile-reset-colors'))?.focus({preventScroll:true});}
}
export function initUiPreferences(){
  panels().forEach(panel=>{panel.dataset.panelId=panel.dataset.panelId||panel.dataset.openView||'tpl';});
  const toolbar=document.getElementById('home-customize-toolbar');
  const syncVisibility=()=>{toolbar.hidden=document.getElementById('dashboard').hidden;};
  new MutationObserver(syncVisibility).observe(document.getElementById('dashboard'),{attributes:true,attributeFilter:['hidden']});syncVisibility();
  document.getElementById('home-customize').addEventListener('click',openHomeEditor);
  document.getElementById('profile-customize-home').addEventListener('click',openHomeEditor);
  document.getElementById('profile-reset-colors').addEventListener('click',async event=>{
    if(!await askConfirm('Ripristinare le preferenze dei colori? I turni già salvati conservano il proprio colore.','Ripristina'))return;
    const finish=beginAction(event.currentTarget);if(!finish)return;
    try{
      const response=await fetch('/api/preferences/colors',{method:'DELETE',headers:accountHeaders()});
      if(!response.ok)throw Error('Preferenze non ripristinate.');
      await refreshUiPreferences({afterWrite:true});showNotice('Preferenze dei colori ripristinate.');
    }catch(error){showNotice(error.message,'error');}finally{finish();}
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshUiPreferences().catch(()=>{});});
  window.addEventListener('online',()=>refreshUiPreferences().catch(()=>{}));
  window.addEventListener('focus',()=>refreshUiPreferences().catch(()=>{}));
  document.addEventListener('privacychange',()=>refreshUiPreferences().catch(()=>{}));
  refreshUiPreferences().catch(()=>{});
}
function openHomeEditor(){
  if(editing)return;editing=true;
  const visible=panels().filter(panel=>!panel.hidden);
  const before=visible.map(panel=>panel.dataset.panelId),labels=new Map(visible.map(panel=>[panel.dataset.panelId,panel.querySelector('.home-panel-title').textContent.trim()]));
  let order=[...before],dragged=null;
  const overlay=document.createElement('div');overlay.className='modal-overlay';
  overlay.innerHTML='<section class="modal-body surface home-order-dialog" role="dialog" aria-modal="true" aria-labelledby="home-order-title"><div class="modal-header"><h2 id="home-order-title">Personalizza home</h2><button type="button" class="ibtn" data-close aria-label="Chiudi"><svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg></button></div><p class="muted">Trascina i pannelli oppure usa Sposta su e Sposta giù. L’elenco mostra l’anteprima dell’ordine su tutti i dispositivi.</p><ol class="home-order-list" aria-label="Anteprima ordine home"></ol><p class="muted" role="status" data-status></p><div class="shift-form-actions"><button type="button" class="btn btn-primary" data-save>Salva ordine</button><button type="button" class="btn btn-secondary" data-reset>Ordine predefinito</button><button type="button" class="btn btn-secondary" data-cancel>Annulla</button></div></section>';
  const list=overlay.querySelector('ol'),status=overlay.querySelector('[data-status]');
  const close=saved=>{if(!saved)applyOrder(before);editing=false;overlay.remove();};
  const move=(key,index)=>{
    const from=order.indexOf(key);if(from<0||index<0||index>=order.length)return;
    order.splice(from,1);order.splice(index,0,key);render();applyOrder(order);
    status.textContent=labels.get(key)+' in posizione '+(index+1)+' di '+order.length;
  };
  const render=()=>{
    const focus=overlay.contains(document.activeElement)?document.activeElement.dataset.focusKey:null;
    list.replaceChildren();
    order.forEach((key,index)=>{
      const row=document.createElement('li');row.draggable=true;row.dataset.panelId=key;
      const title=document.createElement('strong');title.textContent=(index+1)+'. '+labels.get(key);row.append(title);
      for(const [direction,label,delta] of [['up','Sposta su',-1],['down','Sposta giù',1]]){
        const button=document.createElement('button');button.type='button';button.className='ibtn move-'+direction;
        button.dataset.focusKey=key+'-'+direction;button.setAttribute('aria-label',label+' '+labels.get(key));
        button.disabled=index+delta<0||index+delta>=order.length;
        button.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-back"/></svg>';
        button.addEventListener('click',()=>move(key,index+delta));row.append(button);
      }
      row.addEventListener('dragstart',event=>{dragged=key;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',key);});
      row.addEventListener('dragover',event=>{event.preventDefault();event.dataTransfer.dropEffect='move';});
      row.addEventListener('drop',event=>{event.preventDefault();if(dragged)move(dragged,order.indexOf(key));dragged=null;});
      row.addEventListener('dragend',()=>{dragged=null;});list.append(row);
    });
    if(focus){const buttons=[...list.querySelectorAll('button')],target=buttons.find(button=>button.dataset.focusKey===focus&&!button.disabled);
      const key=focus.replace(/-(up|down)$/,'');(target||buttons.find(button=>button.dataset.focusKey.startsWith(key+'-')&&!button.disabled)||list.querySelector('button:not(:disabled)'))?.focus();}
  };
  const cancel=()=>close(false);
  overlay.querySelector('[data-close]').addEventListener('click',cancel);overlay.querySelector('[data-cancel]').addEventListener('click',cancel);
  overlay.addEventListener('keydown',event=>{if(event.key==='Escape'&&!overlay.querySelector('[data-save]').disabled){event.preventDefault();cancel();}});
  overlay.querySelector('[data-reset]').addEventListener('click',()=>{order=defaultOrder.filter(key=>labels.has(key));render();applyOrder(order);status.textContent='Anteprima dell’ordine predefinito. Salva per confermare.';});
  overlay.querySelector('[data-save]').addEventListener('click',async event=>{
    const finish=beginAction(event.currentTarget,'Salvataggio…',overlay.querySelectorAll('button'));if(!finish)return;
    try{
      const response=await fetch('/api/preferences/home',{method:'PUT',headers:{'Content-Type':'application/json',...accountHeaders()},body:JSON.stringify({home_order:order})});
      if(!response.ok)throw Error('Ordine non salvato. Riprova.');
      preferences.home_order=(await response.json()).home_order;applyOrder(preferences.home_order);close(true);showNotice('Ordine della home salvato nel tuo account.');
    }catch(error){status.textContent=error.message;}finally{finish();}
  });
  render();document.body.append(overlay);
}
