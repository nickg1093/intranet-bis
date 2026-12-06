// Presentation only: use the Calendar engine's current/proposed/delta values.
const metricGroups=[
 ['Ore e presenza',[['worked_actual','Presenza',true],['paid_total','Ore retribuite',true]]],
 ['Straordinari e recuperi',[['overtime_gross','Straordinario lordo',true],['shortfall','Carenza',true],['compensatory','Recupero compensativo',true],['overtime_ferial','Saldo straordinario feriale',true],['overtime_festive','Straordinario festivo',true],['overtime','Saldo straordinario complessivo',true]]],
 ['Maggiorazioni e festività',[['night','Notturno complessivo',true],['night_ferial','Notturno feriale',true],['festive_night','Notturno festivo',true],['festive_work','Lavoro festivo ordinario',true],['festive_work_days','Giornate festive lavorate',false],['holiday_not_enjoyed','Festività non godute',false],['sunday_work_days','Domeniche lavorate',false],['missed_rest','Mancato riposo',true],['missed_rest_days','Giornate di mancato riposo',false]]],
 ['Riposi',[['rests','Riposi ordinari',false],['comp_rests','Riposi compensativi',false]]]
];
export function comparisonGroups(impact,items=[],showAll=false){
 const groups=[...metricGroups,['Indennità e buoni pasto',items.map(i=>[i.id,i.label,false])]];
 return groups.map(([label,metrics])=>({label,rows:metrics.flatMap(([key,label,minutes])=>{
  const current=impact?.current?.[key],proposed=impact?.proposed?.[key],delta=impact?.delta?.[key];
  if(![current,proposed,delta].every(Number.isFinite)||(!showAll&&delta===0))return [];
  return [{key,label,minutes,current,proposed,delta}];
 })})).filter(g=>g.rows.length);
}
export function comparisonScopes(c){
 if(!c?.impact)return [];
 return [{id:'exchanges',impact:c.impact},...(c.months||[]).filter(m=>m?.month&&m.current&&m.proposed&&m.delta).map(m=>({id:m.month,impact:m}))];
}
export function createBundleUI({node,svg,btn,api,fmt,min,run,askConfirm,showReview,reviewRow,hideModal,showNotice,finish,root,panel,error,formatMailDraft,buildMailDraftLink,sheets,sheetButton,secondaryActions,monthLabel}){
 let model=null,sequence=0,controller=null;
 const host=()=>panel;
 const clear=()=>{sequence++;model=null;controller?.abort();controller=null;host().replaceChildren();host().hidden=true;};
 const work=o=>o?.kind==='work';
 const describe=o=>!o?'Da indicare dal collega':work(o)?o.code+' · '+o.start_time+'–'+o.end_time+' · '+min(o.paid_minutes):o.kind==='comp_rest'?'Riposo compensativo':'Riposo';
 const title=(v)=>node('h3',v,'swap-bundle-heading');
 function pairCard(x,index,{remove=null}={}){
  const c=node('article',null,'surface swap-item swap-bundle-card'),h=node('header',null,'swap-bundle-header');
  h.append(node('strong',x.own_date===x.other_date?fmt(x.own_date):'Scambio '+(index+1)));
  if(remove){const b=btn('Rimuovi scambio '+(index+1),remove,false,'trash');b.className='shift-control swap-bundle-remove';b.setAttribute('aria-label','Rimuovi scambio '+(index+1));b.querySelector('span').className='swap-visually-hidden';h.append(b);}
  const pair=node('div',null,'swap-pair swap-pair-structured');
  for(const [label,o,date,rest] of [['Cedi',x.own,x.own_date,x.own_rest],['Ricevi',x.other,x.other_date,x.other_rest]]){
   const b=node('div',null,'swap-pair-side');
   b.append(node('strong',label,'swap-pair-label'));
   if(x.own_date!==x.other_date)b.append(node('time',fmt(date),'swap-pair-date'));
   b.append(node('strong',o?.code||'Da concordare','swap-pair-code'));
   if(work(o)){b.append(node('span',o.start_time+'–'+o.end_time,'swap-pair-time'));if(o.end_time<=o.start_time)b.append(node('small','Termina il giorno successivo','swap-pair-date'));b.append(node('small',min(o.paid_minutes)+' retribuite','swap-pair-paid'));}
   if(rest)b.append(node('small',describe(rest),'muted'));
   pair.append(b);
  }
  c.append(h,pair);
  if(x.own_date!==x.other_date)c.append(node('p','Il tuo tipo di riposo rimane personale; si sposta alla data del turno ceduto.','muted'));
  return c;
 }
 const deltaClass=n=>n>0?'swap-delta-up':n<0?'swap-delta-down':'swap-delta-zero';
 const absolute=(n,minutes)=>Number.isFinite(n)?(n<0?'−':'')+(minutes?min(Math.abs(n)):String(Math.abs(n))):'—';
 const signed=(n,minutes=false)=>Number.isFinite(n)?(n>0?'+':'')+absolute(n,minutes):'—';
 function deltaValue(tag,n,minutes){
  const value=node(tag,signed(n,minutes),deltaClass(n));
  if(Number.isFinite(n))value.setAttribute('aria-label',n===0?'Invariato':(n>0?'Incremento di ':'Diminuzione di ')+absolute(Math.abs(n),minutes));
  return value;
 }
 function comparison(c,items=[],expanded=false){
  const wrap=node('section',null,'swap-form-section swap-bundle-comparison');
  if(!c?.impact){wrap.append(title('Confronto del mio calendario'),node('p','Confronto non disponibile: verifica che tutti i turni siano completi e ancora validi nel Calendario.','muted'));return wrap;}
  if(!expanded){
   wrap.append(title('Effetto sul mio calendario'));
   const grid=node('div',null,'swap-bundle-totals');
   for(const [key,label] of [['paid_total','Ore retribuite'],['overtime','Saldo straordinario']]){
    const delta=c.impact.delta?.[key];if(!Number.isFinite(delta))continue;
    const row=node('div',null,'swap-bundle-total');row.append(node('span',label),deltaValue('strong',delta,true));grid.append(row);
   }
   if(grid.childElementCount)wrap.append(grid);
   wrap.append(sheetButton('Confronto ore e indennità',()=>comparison(c,items,true),'chart'));
   return wrap;
  }
  const scopes=comparisonScopes(c),scopeControls=node('div',null,'swap-impact-scopes'),body=node('div',null,'swap-impact-body'),filter=node('button','Mostra tutte le voci','shift-control swap-impact-filter'),summary=node('p',null,'muted swap-impact-summary');
  let scope=scopes[0],showAll=false;
  scopeControls.setAttribute('role','group');scopeControls.setAttribute('aria-label','Periodo del confronto');
  filter.type='button';filter.setAttribute('aria-pressed','false');
  summary.setAttribute('role','status');
  const scopeLabel=s=>s.id==='exchanges'?'Giornate scambiate':monthLabel(s.id+'-01',true);
  const scopeButtons=scopes.map(s=>{
   const button=node('button',scopeLabel(s),'shift-control');button.type='button';button.setAttribute('aria-pressed',String(s===scope));button.addEventListener('click',()=>{scope=s;paint();});scopeControls.append(button);return {s,button};
  });
  const table=rows=>{
   const t=node('table',null,'swap-preview-table swap-impact-table'),head=node('thead'),header=node('tr'),tbody=node('tbody');
   for(const label of ['Voce','Attuale','Proposto','Δ']){const th=node('th',label);th.scope='col';if(label==='Δ')th.setAttribute('aria-label','Differenza');header.append(th);}
   head.append(header);t.append(head,tbody);
   for(const r of rows){
    const row=node('tr'),th=node('th',r.label);th.scope='row';row.dataset.metric=r.key;
    row.append(th,node('td',absolute(r.current,r.minutes)),node('td',absolute(r.proposed,r.minutes)),deltaValue('td',r.delta,r.minutes));tbody.append(row);
   }
   return t;
  };
  function paint(){
   for(const {s,button} of scopeButtons)button.setAttribute('aria-pressed',String(s===scope));
   filter.setAttribute('aria-pressed',String(showAll));filter.textContent=showAll?'Mostra solo le differenze':'Mostra tutte le voci';
   summary.textContent=scope.id==='exchanges'?'Confronto complessivo delle giornate coinvolte.':'Totali del mese intero prima e dopo lo scambio.';
   body.replaceChildren();
   const groups=comparisonGroups(scope.impact,items,showAll);
   if(!groups.length)body.append(node('p','Nessuna variazione nelle voci disponibili per questo periodo.','muted'));
   for(const group of groups){const section=node('section',null,'swap-impact-group');section.append(node('h4',group.label),table(group.rows));body.append(section);}
  }
  filter.addEventListener('click',()=>{showAll=!showAll;paint();});
  wrap.append(node('p','Il confronto riguarda solo il tuo calendario.','muted'),scopeControls,summary);
  if(scopes.length>2)wrap.append(node('p','Controlla anche i singoli mesi: variazioni opposte possono compensarsi nel totale delle giornate scambiate.','muted'));
  wrap.append(filter,body);
  const legend=node('div',null,'swap-impact-legend');
  legend.append(node('span','+ Incremento','swap-delta-up'),node('span','− Diminuzione','swap-delta-down'),node('span','0 Invariato','swap-delta-zero'));
  wrap.append(legend,node('p','I colori indicano variazioni quantitative, non guadagni o perdite in euro. Le indennità sono conteggiate per giornata; gli importi in busta paga non sono calcolati.','muted'));
  paint();return wrap;
 }
 function choiceField(label,value,choices,onChange){
  const field=node('div',null,'field swap-bundle-field'),caption=node('label',label),button=node('button',null,'shift-control swap-bundle-choice');
  const id='swap-bundle-choice-'+(++sequence);caption.htmlFor=id;button.id=id;button.type='button';button.setAttribute('aria-haspopup','dialog');
  const current=choices.find(c=>c.value===value);button.append(node('span',current?.label||'Scegli una giornata'),svg('chevron-down'));
  button.addEventListener('click',()=>{
   const options=node('div',null,'swap-bundle-choice-list'),filter=node('input');filter.type='search';filter.placeholder='Cerca data o codice';filter.setAttribute('aria-label','Cerca '+label.toLocaleLowerCase('it-IT'));const list=node('div',null,'swap-bundle-choices');
   const paint=()=>{const q=filter.value.trim().toLocaleLowerCase('it-IT');list.replaceChildren();for(const item of choices.filter(c=>c.label.toLocaleLowerCase('it-IT').includes(q))){const b=node('button',item.label,'shift-control');b.type='button';b.setAttribute('aria-pressed',String(item.value===value));b.addEventListener('click',()=>{sheets.closeAll(false);onChange(item.value);});list.append(b);}if(!list.childElementCount)list.append(node('p','Nessuna corrispondenza.','muted'));};
   filter.addEventListener('input',paint);options.append(filter,list);paint();sheets.open(label,options,{origin:button,focus:filter});
  });field.append(caption,button);return field;
 }
 const ownAt=date=>model?.own.find(x=>x.from===date);
 const peerAt=date=>model?.shared.find(x=>x.from===date)||model?.original?.exchanges.flatMap(x=>[x.other,x.other_rest]).find(x=>x?.from===date)||model?.publicOffer?.from===date&&model.publicOffer||null;
 function draftChoices(){
  if(!model)return [];
  return model.pairs.map(p=>({own_date:p.own_date,other_date:p.other_date,own:ownAt(p.own_date)||null,other:peerAt(p.other_date),own_rest:p.own_date!==p.other_date?ownAt(p.other_date)||null:null,other_rest:p.own_date!==p.other_date?peerAt(p.own_date):null}));
 }
 function ownChoices(){return model.own.filter(work).map(o=>({value:o.from,label:fmt(o.from)+' · '+describe(o)}));}
 function peerChoices(ownDate){
  const dates=new Map();
  for(const o of model.shared.filter(work))if(o.from===ownDate||['rest','comp_rest'].includes(ownAt(o.from)?.kind))dates.set(o.from,{value:o.from,label:fmt(o.from)+' · '+describe(o)});
  for(const o of [model.publicOffer,...(model.original?.exchanges.map(x=>x.other)||[])].filter(work))if(o.from===ownDate||['rest','comp_rest'].includes(ownAt(o.from)?.kind))dates.set(o.from,{value:o.from,label:fmt(o.from)+' · '+describe(o)});
  if(ownDate&&!dates.has(ownDate))dates.set(ownDate,{value:ownDate,label:fmt(ownDate)+' · turno da indicare'});
  for(const o of model.own.filter(x=>['rest','comp_rest'].includes(x.kind)))if(!dates.has(o.from))dates.set(o.from,{value:o.from,label:fmt(o.from)+' · turno da indicare'});
  return [...dates.values()].sort((a,b)=>a.value.localeCompare(b.value));
 }
 const invalidate=()=>{if(model?.pending?.uncertain)throw Error('Esito non confermato. Riprova lo stesso invio o controlla I miei cambi.');if(model)model.pending=null;};
 function change(i,key,value){try{invalidate();const p=model.pairs[i];p[key]=value;if(key==='own_date'&&!peerChoices(value).some(x=>x.value===p.other_date))p.other_date=value;render();host().querySelectorAll('[data-pair-index="'+i+'"] .swap-bundle-choice')[key==='own_date'?0:1]?.focus({preventScroll:true});}catch(e){error(e.message);}}
 function render(){
  const m=model;if(!m)return;host().replaceChildren();host().hidden=false;
  host().append(title(m.original?'Controproposta':'Proposta di cambio'),node('p',m.peer.name+' · '+(m.peer.qualification==='captain'?'Comandante':'Marinaio'),'swap-meta'));
  const count=node('p',m.pairs.length+' '+(m.pairs.length===1?'scambio':'scambi')+' · Scegli i turni da scambiare.','muted');host().append(count);
  if(!m.own.length){host().append(node('p','Non risultano giornate ammissibili. Inserisci prima i turni nel Calendario personale.','muted'));host().append(btn('Torna ai cambi',()=>finish(),false,'close'));return;}
  const list=node('div',null,'swap-bundle-list');
  for(const [i,p] of m.pairs.entries()){
   const article=node('article',null,'surface swap-item swap-bundle-card');article.dataset.pairIndex=String(i);
   const header=node('header',null,'swap-bundle-header');header.append(node('strong','Scambio '+(i+1)));
   if(m.pairs.length>1){const b=btn('Rimuovi scambio '+(i+1),()=>{invalidate();m.pairs.splice(i,1);render();},false,'trash');b.className='shift-control swap-bundle-remove';b.setAttribute('aria-label','Rimuovi scambio '+(i+1));b.querySelector('span').className='swap-visually-hidden';header.append(b);}
   article.append(header);
   const grid=node('div',null,'swap-bundle-fields');
   grid.append(choiceField('Turno che cedo',p.own_date,ownChoices(),v=>change(i,'own_date',v)),choiceField('Turno che ricevo',p.other_date,peerChoices(p.own_date),v=>change(i,'other_date',v)));
   article.append(grid);
   if(p.own_date&&p.other_date&&p.own_date!==p.other_date){const rest=ownAt(p.other_date);article.append(node('p',rest?'Il tuo '+(rest.kind==='comp_rest'?'riposo compensativo':'riposo')+' passa dal '+fmt(p.other_date)+' al '+fmt(p.own_date)+'.':'Per due date deve risultare un tuo riposo nella giornata che ricevi.','muted'));}
   if(p.other_date&&!peerAt(p.other_date))article.append(node('p','Turno del collega non condiviso: sarà il destinatario a indicarlo.','muted'));
   list.append(article);
  }
  host().append(list);
  const add=btn('Aggiungi un altro turno',()=>{invalidate();if(m.pairs.length>=20)throw Error('Massimo 20 scambi per trattativa.');m.pairs.push({own_date:'',other_date:''});render();host().querySelector('[data-pair-index="'+(m.pairs.length-1)+'"] button')?.focus();},false,'plus');add.disabled=m.pairs.length>=20;host().append(add);
  const actions=node('div',null,'swap-actions');actions.append(btn('Verifica proposta',preview,true,'check'),btn('Annulla',async()=>{if(m.pending?.uncertain&&!await askConfirm('Esito non confermato. Controlla I miei cambi prima di inviare di nuovo.','Torna ai cambi'))return;await finish();},false,'close'));host().append(actions);
 }
 async function start({peer,original=null,offer=null,share=null,ownDate='',otherDate='',ownKind=null}){
  const stamp=++sequence,context=original?'?thread='+encodeURIComponent(original.id):offer?'?offer='+encodeURIComponent(offer.id):'';
  const [own,shared]=await Promise.all([api('/bundles/calendar'),api('/bundles/peer/'+encodeURIComponent(peer.key)+context)]);
  if(stamp!==sequence)return;
  model={peer,original,offer_id:offer?.id||original?.offer_id||null,publicOffer:offer?.offer||null,share_id:share?.id||null,own,shared,pairs:[],pending:null};
  if(original)model.pairs=original.exchanges.map(x=>({own_date:x.own_date,other_date:x.other_date}));
  else {
   const incoming=otherDate||offer?.offer?.from||(share?.offer?.kind==='work'?share.date:'')||'';
   let ownSelected=ownKind==='rest'||ownKind==='comp_rest'?'':ownDate;
   const ownWork=own.find(x=>x.from===incoming&&work(x));
   if(!ownSelected&&ownWork&&ownKind!=='rest'&&ownKind!=='comp_rest')ownSelected=incoming;
   model.pairs=[{own_date:ownSelected||'',other_date:incoming||ownSelected||''}];
  }
  render();host().querySelector('button')?.focus({preventScroll:true});
 }
 function body(m){return {id:m.original?.id||m.pending?.id||crypto.randomUUID(),...(m.original?{thread_id:m.original.id,revision:m.original.revision}:{}),peer:m.peer.key,...(m.offer_id?{offer_id:m.offer_id}:{}),...(m.share_id?{share_id:m.share_id}:{}),exchanges:m.pairs.map(x=>({...x}))};}
 async function preview(){
  const m=model;if(!m)return;
  if(m.pairs.some(x=>!x.own_date||!x.other_date))throw Error('Completa le due giornate di ogni scambio.');
  if(m.pending?.uncertain){review(m,m.pending.result);return;}
  const request=body(m);m.pending={id:request.id,operation_id:crypto.randomUUID(),request};
  const result=await api('/bundles/preview','POST',request);
  if(model!==m)return;
  m.pending.result=result;review(m,result);
 }
 function review(m,result){
  const details=node('div',null,'swap-bundle-list');
  for(const [i,x] of result.exchanges.entries())details.append(pairCard(x,i));
  details.append(comparison(result.comparison,result.allowance_items||[]));
  showReview({title:'Controlla la proposta',rows:[reviewRow('Collega',m.peer.name),reviewRow('Scambi',String(result.exchanges.length))],comparison:details,label:'Invia proposta',note:result.complete?'Il collega potrà accettare o modificare l’intero pacchetto. Dopo l’accordo, il mittente incaricato potrà aggiornare entrambi i calendari confermando l’invio dell’email.':'Il collega dovrà completare i turni mancanti. Nessun calendario viene modificato fino alla conferma finale del mittente.',action:async()=>{
   const p=m.pending;if(model!==m||!p?.result)throw Error('Riapri la verifica.');
   try{await api('/operations/recovery','POST',{id:p.operation_id});}catch(e){throw Error('Non è stato possibile registrare il riferimento di recupero. Nessuna nuova proposta inviata.');}
   try{await api('/bundles','POST',{...p.request,operation_id:p.operation_id,review_token:p.result.review_token});}
   catch(e){if(e.uncertain)p.uncertain=true;else try{await api('/operations/recovery/ack','POST',{ids:[p.operation_id]});}catch{}throw e;}
   try{await api('/operations/recovery/ack','POST',{ids:[p.operation_id]});}catch{}
   hideModal('review-modal');await finish(p.request.id);showNotice('Proposta inviata.');
  }});
 }
 async function act(t,action){
  const result=await api('/bundles/'+encodeURIComponent(t.id)+'/action','POST',{revision:t.revision,action});await finish(t.id);return result;
 }
 function label(t){
  if(t.status==='pending')return t.mine_author?'In attesa del collega':t.complete?'Proposta ricevuta':'Completa la proposta';
  if(['agreed','approved'].includes(t.status))return t.mail_sent?'Mail inviata · calendari da aggiornare':'Accordo tra colleghi';
  return ({completed:'Calendari aggiornati',refused:'Esito negativo',cancelled:'Annullata',rejected:'Rifiutata',expired:'Scaduta'})[t.status]||t.status;
 }
 async function mail(t){
  const d=await api('/bundles/'+t.id+'/mail'),content=node('div',null,'swap-form-section'),area=node('textarea',null,'swap-copy-text');area.readOnly=true;area.rows=9;area.value=d.body;area.setAttribute('aria-label','Testo della richiesta email');
  const copy=async value=>{try{await navigator.clipboard.writeText(value);area.value=d.body;showNotice('Testo copiato.');}catch{area.value=value;area.focus();area.select();}};
  const buttons=node('div',null,'shift-form-actions');buttons.append(btn('Copia email completa',()=>copy(formatMailDraft(d)),false,'copy'),btn('Copia solo il testo',()=>copy(d.body),false,'copy'));
  content.append(area,buttons);
  showReview({title:t.mail_sent?'Riepilogo della richiesta':'Richiesta via email',rows:[reviewRow('A',d.to),reviewRow('Cc',d.cc||'Non autorizzata'),reviewRow('Oggetto',d.subject)],comparison:content,note:t.mail_sent?'Testo ricostruito dai dati della pratica, non copia della posta già spedita. Non reinviare automaticamente la richiesta.':'Invia la bozza nella tua app di posta. Aprire o copiare la bozza non modifica lo stato.',action:null});
  const link=document.getElementById('swap-review-mail-link');if(!t.mail_sent){link.href=buildMailDraftLink(d);link.hidden=false;}
  document.getElementById('swap-review-confirm').hidden=true;const close=document.getElementById('swap-review-cancel');close.querySelector('span').textContent='Chiudi';(t.mail_sent?close:link).focus({preventScroll:true});
 }
 async function calendarReview(t,options){
  const path='/bundles/'+t.id,body={revision:t.revision,...(options===undefined?{}:{options})},p=await api(path+'/calendar-preview','POST',body);
  options=structuredClone(p.options||{});
  const content=node('div',null,'swap-bundle-list'),allowances=node('div',null,'swap-bundle-list');
  const stale=node('p','Indennità modificate. Aggiorna il riepilogo prima di confermare.','muted');stale.hidden=true;stale.setAttribute('role','status');
  const totals=comparison(p,p.allowance_items);
  let dirty=false;
  const recalculate=btn('Aggiorna riepilogo',()=>calendarReview(t,options),false,'refresh');recalculate.disabled=true;
  for(const row of p.changes.filter(x=>x.kind==='work')){
   const field=node('fieldset',null,'swap-form-section');field.append(node('legend',fmt(row.date)+' · '+row.to));
   const automatic=node('input');automatic.type='checkbox';automatic.checked=row.extras.__auto===1;const l=node('label',null,'shift-extra-flag');l.append(automatic,node('span','Indennità automatiche'));field.append(l);
   const checks=[];
   for(const a of p.allowance_items){const check=node('input');check.type='checkbox';check.checked=!!row.extras[a.id];check.disabled=automatic.checked;const l=node('label',null,'shift-extra-flag');l.append(check,node('span',a.label));field.append(l);checks.push([a.id,check]);}
   const update=()=>{for(const [,check] of checks)check.disabled=automatic.checked;options[row.date]={extras_auto:automatic.checked,extras:Object.fromEntries(checks.map(([id,c])=>[id,Number(c.checked)]))};dirty=true;totals.hidden=true;stale.hidden=false;recalculate.disabled=false;document.getElementById('swap-review-confirm').disabled=true;};
   automatic.addEventListener('change',update);for(const [,check] of checks)check.addEventListener('change',update);allowances.append(field);
  }
  content.append(totals,stale,sheetButton('Modifica indennità',()=>allowances,'edit'),recalculate);
  showReview({title:'Conferma finale del cambio',rows:p.days.map(day=>{const row=reviewRow(fmt(day.date),'');const value=row.lastElementChild;value.replaceChildren(...day.people.map(person=>node('div',person.name+': da '+person.before+' a '+person.after)));return row;}),comparison:content,label:'Ho inviato l’email e confermo il cambio',note:'Con questa conferma aggiorni entrambi i calendari. Le indennità che puoi modificare sono soltanto le tue.',action:async()=>{
   if(dirty)throw Error('Aggiorna prima il riepilogo.');
   let result;
   try{result=await api(path+'/calendar','POST',{revision:t.revision,token:p.token,options,email_confirmed:true});}
   catch(e){
    if(e.uncertain){try{result=await api(path);}catch{}if(result?.status!=='completed')throw Object.assign(Error('Invio email già dichiarato. Non reinviarla. '+(result?'I calendari non risultano aggiornati; riapri il riepilogo e riprova la conferma.':'Esito del salvataggio non verificabile: controlla I miei cambi e riprova la stessa conferma.')),{uncertain:true});}
    else throw Error('Calendari non aggiornati. Se hai già inviato l’email, non reinviarla automaticamente. '+e.message);
   }
   if(result?.status!=='completed')throw Error('Calendari non aggiornati. Riapri il riepilogo, senza reinviare l’email.');
   document.dispatchEvent(new Event('personalshiftschange'));hideModal('review-modal');await finish(t.id);showNotice('Calendari aggiornati.');
  }});
 }
 function card(t,openCounter){
  const c=node('article',null,'surface swap-item swap-bundle-card');c.dataset.proposalId=t.id;c.dataset.practiceId=t.id;
  const head=node('header',null,'swap-bundle-header');head.append(title(t.peer.name),node('span',t.exchanges.length+' '+(t.exchanges.length===1?'scambio':'scambi'),'muted'));c.append(head,node('p',label(t),'swap-meta'));if(t.offer_id)c.append(node('p',t.sender?'Risposta alla tua offerta':'Risposta a un’offerta in Bacheca','swap-meta'));
  const pairs=node('div',null,'swap-bundle-summary');for(const x of t.exchanges.slice(0,2)){const row=node('p',null,'swap-bundle-summary-row');row.append(node('span',x.own_date===x.other_date?fmt(x.own_date):fmt(x.own_date)+' – '+fmt(x.other_date),'muted'),node('strong',(x.own?.code||'Da concordare')+' ↔ '+(x.other?.code||'Da concordare')));pairs.append(row);}c.append(pairs,sheetButton('Tutti gli scambi ('+t.exchanges.length+')',()=>{const list=node('div',null,'swap-bundle-list');for(const [i,x] of t.exchanges.entries())list.append(pairCard(x,i));return list;},'exchange'));
  if(t.comparison)c.append(sheetButton('Confronto ore e indennità',()=>comparison(t.comparison,t.allowance_items||[],true),'chart'));
  const next=node('p',null,'swap-next-action'),actions=node('div',null,'swap-actions');let text='';
  const action=(l,a,primary=false,icon='check')=>actions.append(btn(l,async()=>{if(['reject','cancel','company_no'].includes(a)&&!await askConfirm(l+'? '+(a==='company_no'?'Il pacchetto non verrà applicato ai calendari.':''),l))return;await act(t,a);},primary,icon));
  if(t.status==='pending'){
   if(!t.mine_author){
    text=t.complete?'Controlla tutto il pacchetto.':'Completa le giornate mancanti con una controproposta.';
    if(t.complete)actions.append(btn('Controlla e accetta',()=>showReview({title:'Accetta l’intero pacchetto',rows:[reviewRow('Collega',t.peer.name),reviewRow('Scambi',String(t.exchanges.length))],comparison:(()=>{const list=node('div',null,'swap-bundle-list');for(const [i,x] of t.exchanges.entries())list.append(pairCard(x,i));list.append(comparison(t.comparison,t.allowance_items||[]));return list;})(),label:'Accetta tutti gli scambi',note:'Accettando l’intero pacchetto concordi anche l’aggiornamento di entrambi i calendari dopo la conferma dell’invio dell’email da parte di '+t.sender_name+'. Nessuna giornata cambia adesso.',action:async()=>{await act(t,'accept');hideModal('review-modal');}}),true,'check'));
    actions.append(btn(t.complete?'Controproponi':'Completa proposta',()=>openCounter(t),!t.complete,'exchange'));action('Rifiuta','reject',false,'close');
   }else{text='Attendi la risposta del collega.';actions.append(btn('Modifica proposta',()=>openCounter(t),false,'edit'));action('Ritira','cancel',false,'close');}
  }else if(['agreed','approved'].includes(t.status)){
   text='Email a cura di '+t.sender_name+'. ';
   if(t.sender){
    text+=t.mail_sent?'Invio già dichiarato: verifica e conferma l’aggiornamento dei calendari. Non reinviare automaticamente.':'Prepara la richiesta e inviala dalla tua app di posta. Dopo l’invio, conferma il cambio.';
    if(!t.mail_sent)actions.append(btn('Prepara email',()=>mail(t),true,'mail'));
    actions.append(btn('Ho inviato l’email e confermo il cambio',()=>calendarReview(t),true,'check'));
    if(t.mail_sent)actions.append(btn('Consulta richiesta',()=>mail(t),false,'mail'));
   }else{
    text+=t.mail_sent?'Attendi la conferma finale dell’incaricato.':'Attendi che il collega invii l’email e confermi il cambio. L’indirizzo in Cc è facoltativo.';
    if(!t.mail_sent&&t.status==='agreed')action(t.cc_allowed?'Revoca Cc':'Autorizza Cc',t.cc_allowed?'cc_revoke':'cc_allow',false,'mail');
   }
   if(!t.mail_sent&&t.status==='agreed'&&!t.outcome&&!t.other_outcome)action('Ritira accordo','cancel',false,'close');
  }
  if(text){next.textContent=text;c.append(next);}
  if(actions.childElementCount){if(['agreed','approved'].includes(t.status)&&t.sender){const primary=[...actions.children].filter(b=>b.classList.contains('btn-primary'));for(const button of primary.slice(1))button.remove();secondaryActions(actions,{preferFirst:true});for(const button of primary.slice(1))actions.insertBefore(button,actions.querySelector('.swap-action-menu'));}else secondaryActions(actions,{preferFirst:true});c.append(actions);}
  return c;
 }
 return {start,clear,card,label,active:()=>!!model,uncertain:()=>!!model?.pending?.uncertain};
}
