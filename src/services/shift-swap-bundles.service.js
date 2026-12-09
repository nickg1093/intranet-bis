import {isPendingAssignment,assignmentDescription} from '../../public/js/shift-assignment.js';
// Package negotiation engine. Existing calendar and roster primitives are injected
// by shift-swaps.service; no independent payroll or recurrence implementation.
import db from '../config/database.js';
import {createHmac} from 'node:crypto';
import {getJwtSecret} from '../config/security.js';
import {contactConsent} from './shift-swaps-privacy.service.js';
import {compatibleProfiles, calendarScreen, isRestKind, todayRome, safetyInterval, workRow, wantedMatches} from './shift-matching.service.js';
import {addDays, validDate, validateShift} from './shift-math.js';
import {automaticExtras, extrasOf, totalsWithAllowances, allowanceIds, allowanceItems} from './shift-allowances.service.js';
import {preferredShiftColor} from './user-preferences.js';

export function makeBundleEngine(d){
 const {prepare,fail,enabled,canCalendar,user,name,rows,projectedRows,calendarOffer,rosterOffer,sharedCurrent,shared,activeWanted,req,lockCheck,intersects,reviewToken,validKey,materializeRules,syncAutoRosterAfterCalendar}=d;
 const parse=JSON.parse, max=20;
 const contactKey=id=>createHmac('sha256',getJwtSecret()).update('shift-swaps/contact/v2/'+id).digest('hex');
 const get=id=>prepare('SELECT * FROM shift_swap_threads WHERE id=?').get(id);
 const side=(t,id)=>t.a_id===id?'a':'b';
 const other=s=>s==='a'?'b':'a';
 const peerId=(t,id)=>t.a_id===id?t.b_id:t.a_id;
 const isFuture=date=>validDate(date)&&date>todayRome()&&date<=addDays(todayRome(),366);
 const expired=t=>['pending','agreed','approved'].includes(t.status)&&parse(t.exchanges_json).some(x=>[x.a_date,x.b_date].some(date=>date<=todayRome()));
 const assertMe=id=>{const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);return me;};
 function assertPair(id,peer){
  const me=assertMe(id),p=enabled(peer);
  if(id===peer||!compatibleProfiles(me,p))fail('Collega non disponibile.',404);
  return [me,p];
 }
 function thread(id,tid){
  const t=get(tid);
  if(!t||![t.a_id,t.b_id].includes(id))fail('Pratica non disponibile.',404);
  assertPair(id,peerId(t,id));return t;
 }
 const canContact=(id,p)=>contactConsent(p).choice==='accept'||d.rosterEnabled(p)&&prepare('SELECT * FROM shift_swap_roster WHERE user_id=? AND shift_date>? ORDER BY shift_date LIMIT 366').all(p,todayRome()).some(sharedCurrent);
 function peerByKey(id,key){
  if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))fail('Collega non disponibile.',404);
  const me=assertMe(id);
  const candidates=prepare('SELECT id FROM users WHERE professional_role=? AND id<>? AND active=1 AND verified=1 AND approved_at IS NOT NULL').all(me.professional_role,id);
  const found=candidates.find(x=>contactKey(x.id)===key);
  if(!found)fail('Collega non disponibile.',404);
  assertPair(id,found.id);return found.id;
 }
 function ownRows(id){
  assertMe(id);if(!canCalendar(id))fail('Attiva il Calendario personale per utilizzare i cambi concordati.',403);
  const from=addDays(todayRome(),1),to=addDays(todayRome(),366);
  const grouped=new Map();
  for(const row of projectedRows(id,from,to,rows(id,from,to))){const a=grouped.get(row.shift_date)||[];a.push(row);grouped.set(row.shift_date,a);}
  const result=[];
  for(const [date,list] of grouped){if(list.length!==1)continue;const offer=rosterOffer(list[0],date);if(offer)result.push(offer);}
  return result.sort((a,b)=>a.from.localeCompare(b.from));
 }
 function visiblePeers(id,context={}){
  const me=assertMe(id);let forced=null;
  if(context.offer){const r=req(context.offer);if(!r||r.status!=='open'||d.directMarker(r.id)||!d.current(r.owner_id,parse(r.offer_json),parse(r.source_json))||!activeWanted(r,parse(r.offer_json)))fail('Offerta non disponibile.',404);forced=r.owner_id;}
  if(context.share){const s=shared(context.share);if(!s||!sharedCurrent(s))fail('Turno non disponibile.',404);forced=s.user_id;}
  const list=forced?[{id:forced}]:prepare('SELECT id FROM users WHERE id<>? AND professional_role=? AND active=1 AND verified=1 AND approved_at IS NOT NULL ORDER BY cognome,nome,id').all(id,me.professional_role);
  return list.flatMap(({id:p})=>{const u=enabled(p);return compatibleProfiles(me,u)&&p!==id&&(forced||canContact(id,p))?[{key:contactKey(p),...name(u)}]:[];});
 }
 function peerRows(id,key,tid=null,offerId=null){
  const p=peerByKey(id,key);
  if(tid){const t=thread(id,tid);if(peerId(t,id)!==p)fail('Collega non disponibile.',404);}
  else if(!canContact(id,p)){const offer=offerId&&req(offerId);if(!offer||offer.owner_id!==p||offer.status!=='open'||d.directMarker(offer.id)||!d.current(p,parse(offer.offer_json),parse(offer.source_json))||!activeWanted(offer,parse(offer.offer_json)))fail('Collega non disponibile.',404);}
  if(!d.rosterEnabled(p))return [];
  const from=addDays(todayRome(),1),to=addDays(todayRome(),366);
  const shares=prepare('SELECT * FROM shift_swap_roster WHERE user_id=? AND shift_date BETWEEN ? AND ? ORDER BY shift_date').all(p,from,to);
  return d.currentSharesInRange(p,from,to,shares).map(s=>parse(s.offer_json));
 }
 const rowStamp=r=>reviewToken([r.shift_date,r.kind,r.code,r.start_time,r.end_time,r.paid_minutes,r.break_start??null,r.break_end??null,r.series_id??null]);
 function snapshot(id,date,source='self'){
  if(!canCalendar(id)||!isFuture(date))fail('Giornata personale non disponibile.');
  const list=projectedRows(id,date,date,rows(id,date,date));
  if(list.length!==1)fail('Giornata personale non univoca.');
  const row=list[0],offer=rosterOffer(row,date);
  if(!offer)fail('Sono ammessi solo turni lavorativi e riposi ordinari o compensativi.');
  return {offer,stamp:rowStamp(row),source};
 }
 function readPeerSnapshot(p,date,prior,publicOffer){
  const known=prior.find(x=>x?.offer?.from===date);
  if(known){
   try{const actual=snapshot(p,date,known.source);if(actual.stamp!==known.stamp)fail('Una giornata proposta è cambiata.');return known;}catch(e){if(!e.swapStatus)throw e;fail('Una giornata proposta non è più disponibile.');}
  }
  if(publicOffer?.from===date){
   // A public offer authorizes only the disclosed work shift, not adjacent private rows.
   try{const actual=snapshot(p,date,'offer');if(!['kind','from','code','start_time','end_time','paid_minutes'].every(k=>actual.offer[k]===publicOffer[k]))fail('Offerta modificata.');return actual;}catch(e){if(!e.swapStatus)throw e;fail('Offerta non più verificabile.');}
  }
  const share=prepare('SELECT * FROM shift_swap_roster WHERE user_id=? AND shift_date=?').get(p,date);
  if(!share||!sharedCurrent(share))return null;
  return snapshot(p,date,'share');
 }
 const strip=s=>s?.offer||null;
 function orient(t,x,id){
  const s=side(t,id),p=other(s);
  return {own_date:x[s+'_date'],other_date:x[p+'_date'],own:strip(x[s]),other:strip(x[p]),own_rest:strip(x[s+'_rest']),other_rest:strip(x[p+'_rest'])};
 }
 function complete(x){
  if(!x.a||!x.b||x.a.offer.kind!=='work'||x.b.offer.kind!=='work')return false;
  return x.a_date===x.b_date||!!x.a_rest&&!!x.b_rest&&isRestKind(x.a_rest.offer.kind)&&isRestKind(x.b_rest.offer.kind);
 }
 function datesOf(x){return [...new Set([x.a_date,x.b_date])];}
 function validBundleLocks(id,off,inc,except){
  const agreements=prepare("SELECT id,exchanges_json FROM shift_swap_threads WHERE (a_id=? OR b_id=?) AND status IN ('agreed','approved') AND id<>?").all(id,id,except||'');
  return agreements.some(t=>parse(t.exchanges_json).some(x=>[x.a?.offer,x.b?.offer,x.a_rest?.offer,x.b_rest?.offer].filter(Boolean).some(o=>intersects(o,off)||intersects(o,inc))));
 }
 function assertFresh(id,expected){
  if(!expected)fail('Completa tutte le giornate prima di accettare.');
  const actual=snapshot(id,expected.offer.from,expected.source);
  if(actual.stamp!==expected.stamp||reviewToken(actual.offer)!==reviewToken(expected.offer))fail('Una giornata è cambiata: prepara una nuova proposta.');
 }
 function assignmentChanged(t,exchanges=parse(t.exchanges_json)){
  if(!['pending','agreed','approved'].includes(t.status))return false;
  for(const x of exchanges)for(const side of ['a','b']){
   const expected=x[side];
   if(!isPendingAssignment(expected?.offer))continue;
   try{assertFresh(t[side+'_id'],expected);}catch(e){if(!e.swapStatus)throw e;return true;}
  }
  return false;
 }
 const assignmentChangedMessage='Una giornata DA ASS è cambiata o non è più disponibile. Ritira la pratica e invia una nuova proposta sui dati aggiornati. Serve una nuova accettazione. Nessun calendario aggiornato.';
 const cleared=JSON.stringify(Object.fromEntries([...allowanceIds].map(k=>[k,0])));
 function restNext(row,kind){return {...row,kind,code:kind==='comp_rest'?'Riposo compensativo':'Riposo',start_time:'00:00',end_time:'00:00',paid_minutes:0,extras_json:cleared,series_id:null,break_start:null,break_end:null};}
 function plan(t,id,exchanges,options={},withTotals=true){
  if(!canCalendar(id))fail('Calendario personale non disponibile.');
  const s=side(t,id),p=other(s),allDates=exchanges.flatMap(datesOf),from=addDays(allDates.slice().sort()[0],-2),to=addDays(allDates.slice().sort().at(-1),2);
  if(options==null||typeof options!=='object'||Array.isArray(options))fail('Indennità non valide.',400);
  const original=projectedRows(id,from,to,rows(id,from,to)),changes=new Map(),incomingRows=[];
  function one(date){const list=original.filter(r=>r.shift_date===date);if(list.length!==1)fail('Giornata non univoca nel calendario.');return list[0];}
  const workDates=new Set(exchanges.map(x=>x[p+'_date']));
  if(Object.keys(options).some(k=>!workDates.has(k)))fail('Indennità per una data non inclusa.',400);
  for(const x of exchanges){
   const own=x[s],inc=x[p],ownRest=x[s+'_rest'];
   if(!complete(x))fail('Il collega deve completare le giornate mancanti.');
   assertFresh(id,own);
   if(x.a_date!==x.b_date)assertFresh(id,ownRest);
   const off=own.offer,incoming=inc.offer;
   if(!validateShift(workRow(incoming))||!isPendingAssignment(incoming)&&!safetyInterval(workRow(incoming)))fail('Orari ricevuti non validi.');
   lockCheck(id,off,incoming,t.id);
   const before=one(off.from),target=one(incoming.from);
   const setting=options[incoming.from]||{},flags=extrasOf(setting);
   if(!flags||setting.extras_auto===false&&setting.extras==null)fail('Indennità non valide.',400);
   const nextWork=automaticExtras({...workRow(incoming),extras_json:JSON.stringify(flags)},user(id),flags,setting.extras_auto!==false);
   const next={...target,...nextWork,note:target.note,series_id:null,break_start:null,break_end:null};
   next.color=preferredShiftColor(id,next);
   if(changes.has(target.shift_date)||off.from!==incoming.from&&changes.has(before.shift_date))fail('Una giornata compare in più scambi.',400);
   changes.set(target.shift_date,{row:target,next,off,incoming});
   incomingRows.push({next,off,incoming});
   if(off.from!==incoming.from){
    if(!isRestKind(target.kind)||target.kind!==ownRest.offer.kind)fail('Il tipo di riposo non corrisponde alla proposta.');
    const rest=restNext(before,target.kind);rest.color=preferredShiftColor(id,rest);
    changes.set(before.shift_date,{row:before,next:rest});
   }
  }
  // All changes are substituted before testing any incoming service. This
  // catches interactions between exchanges, night boundaries and nearby rules.
  const final=original.map(r=>changes.get(r.shift_date)?.next||r);
  for(const {next,off,incoming} of incomingRows){
   const relevant=final.filter(r=>r.shift_date>=addDays(incoming.from,-2)&&r.shift_date<=addDays(incoming.from,2));
   if(calendarScreen(relevant,off,incoming,[next.id]).status!=='unknown')fail('Possibile sovrapposizione o riposo insufficiente nel pacchetto.');
  }
  const items=[...changes.values()].sort((a,b)=>a.row.shift_date.localeCompare(b.row.shift_date));
  const compare=(a,b)=>{const current=totalsWithAllowances(a),proposed=totalsWithAllowances(b);return {current,proposed,delta:Object.fromEntries(Object.keys(current).map(k=>[k,proposed[k]-current[k]]))};};
  const impact=compare(items.map(c=>c.row),items.map(c=>c.next)),months=[];
  if(withTotals)for(const month of [...new Set(items.map(c=>c.row.shift_date.slice(0,7)))].sort()){
   const first=month+'-01',last=addDays(new Date(Date.UTC(+month.slice(0,4),+month.slice(5),1)).toISOString().slice(0,10),-1);
   const before=projectedRows(id,first,last,rows(id,first,last));
   months.push({month,...compare(before,before.map(r=>changes.get(r.shift_date)?.next||r))});
  }
  const token=reviewToken({id:t.id,revision:t.revision,account:id,rows:items.map(c=>[rowStamp(c.row),c.row.note??'',c.row.extras_json??'{}',c.row.color??'',rowStamp(c.next),c.next.extras_json,c.next.color]),impact,months});
  return {items,impact,months,token,allowance_items:allowanceItems};
 }
 function checkAll(t,exchanges){
  try{plan(t,t.a_id,exchanges,{},false);plan(t,t.b_id,exchanges,{},false);}
  catch(e){if(!e.swapStatus)throw e;fail('Il pacchetto non è verificabile su entrambi i calendari: controlla le giornate e i riposi.',409);}
 }
 function planInput(id,body){
  const prior=body.thread_id?thread(id,body.thread_id):null;
  if(prior&&assignmentChanged(prior))fail(assignmentChangedMessage,409);
  if(prior&&(body.id!==prior.id||prior.status!=='pending'||expired(prior)||body.revision!==prior.revision))fail('La proposta è cambiata o non è più modificabile.');
  const peer=prior?peerId(prior,id):peerByKey(id,body.peer);
  const [me,otherUser]=assertPair(id,peer);
  let offerId=prior?.offer_id||body.offer_id||null,publicOffer=null,origin=prior?.origin||'direct';
  if(offerId){
   const r=req(offerId);
   if(!r||r.status!=='open'||d.directMarker(r.id)||![id,peer].includes(r.owner_id))fail('Offerta non disponibile.',404);
   publicOffer=parse(r.offer_json);if(!activeWanted(r,publicOffer)||!d.current(r.owner_id,publicOffer,parse(r.source_json)))fail('Offerta non più disponibile.');
   origin='board';
  }
  if(!prior&&!offerId&&body.share_id){
   const share=shared(body.share_id);if(!share||share.user_id!==peer||!sharedCurrent(share))fail('Turno non disponibile.',404);
   origin='roster';
  }
  if(!prior&&!offerId&&origin==='direct'&&!canContact(id,peer))fail('Collega non disponibile.',404);
  if(!Array.isArray(body.exchanges)||body.exchanges.length<1||body.exchanges.length>max)fail('Inserisci da 1 a '+max+' scambi.',400);
  const t=prior||{id:validKey(body.id),a_id:id,b_id:peer,revision:0,origin,offer_id:offerId,sender_id:offerId?req(offerId).owner_id:id};
  const s=side(t,id),p=other(s),old=prior?parse(prior.exchanges_json):[];
  const known=old.flatMap(x=>[x[p],x[p+'_rest']]).filter(Boolean);
  const occupied=new Set(),exchanges=[];
  for(const pair of body.exchanges){
   const a=pair?.own_date,b=pair?.other_date;
   if(!isFuture(a)||!isFuture(b))fail('Scegli giornate future entro un anno.',400);
   for(const date of new Set([a,b])){if(occupied.has(date))fail('Una giornata compare in più scambi.',400);occupied.add(date);}
   const own=snapshot(id,a);
   if(own.offer.kind!=='work')fail('Seleziona un turno lavorativo da cedere.',400);
   const peerWork=readPeerSnapshot(peer,b,known,publicOffer&&req(offerId).owner_id===peer?publicOffer:null);
   if(peerWork&&peerWork.offer.kind!=='work')fail('La giornata richiesta non contiene un turno lavorativo.');
   const ownRest=a!==b?snapshot(id,b):null;
   if(ownRest&&!isRestKind(ownRest.offer.kind))fail('Per cambiare due date deve risultare un tuo riposo nella giornata che ricevi.');
   const peerRest=a!==b?readPeerSnapshot(peer,a,known,null):null;
   if(a===b&&peerWork&&['code','start_time','end_time','paid_minutes'].every(k=>own.offer[k]===peerWork.offer[k]))fail('I turni sono identici: scegli uno scambio effettivo.',400);
   if(peerRest&&!isRestKind(peerRest.offer.kind))fail('Le due giornate non sono compatibili.');
   const x={[s+'_date']:a,[p+'_date']:b,[s]:own,[p]:peerWork,[s+'_rest']:ownRest,[p+'_rest']:peerRest};
   if(peerWork)lockCheck(id,own.offer,peerWork.offer,t.id);
   else lockCheck(id,own.offer,{kind:'rest',from:b,to:b},t.id);
   exchanges.push(x);
  }
  if(offerId){
   const r=req(offerId),rs=r.owner_id===t.a_id?'a':'b',ps=other(rs),w=activeWanted(r,publicOffer);
   if(!exchanges.some(x=>x[rs+'_date']===publicOffer.from&&x[rs]&&['kind','from','code','start_time','end_time','paid_minutes'].every(k=>x[rs].offer[k]===publicOffer[k])&&w&&(w.mode==='same'?x[ps+'_date']===publicOffer.from:(w.rest_dates||[w.from]).includes(x[ps+'_date']))&&(!x[ps]||wantedMatches(publicOffer,w,x[ps].offer))))fail('La proposta deve comprendere il turno pubblicato e rispettare i criteri dell’offerta.');
  }
  if(exchanges.every(complete))checkAll(t,exchanges);
  const token=reviewToken({id:t.id,base:t.revision,author:id,peer,origin,offerId,exchanges});
  return {t,prior,exchanges,token,peer:otherUser,me,offerId,origin};
 }
 function preview(id,body){
  const v=planInput(id,body),ready=v.exchanges.every(complete);
  const totals=ready?plan(v.t,id,v.exchanges,{},true):null;
  return {review_token:v.token,complete:ready,peer:name(v.peer),exchanges:v.exchanges.map(x=>orient(v.t,x,id)),allowance_items:allowanceItems,comparison:totals?{impact:totals.impact,months:totals.months}:null};
 }
 function addEvent(t,id,type){prepare('INSERT INTO shift_swap_thread_events(thread_id,revision,actor_id,event_type) VALUES(?,?,?,?)').run(t.id,t.revision,id,type);}
 function save(id,body){
  return db.transaction(()=>{
   const operation=validKey(body.operation_id),fingerprint=reviewToken(body);
   const old=prepare('SELECT * FROM shift_swap_thread_revisions WHERE operation_id=?').get(operation);
   if(old){if(old.author_id!==id||old.input_hash!==fingerprint)fail('Identificativo già utilizzato.');return view(id,thread(id,old.thread_id));}
   const v=planInput(id,body),t=v.t;
   if(v.token!==body.review_token)fail('Riapri il riepilogo: i dati sono cambiati.');
   if(!v.prior){
    if(get(t.id)||prepare('SELECT 1 FROM shift_swap_requests WHERE id=?').get(t.id)||prepare('SELECT 1 FROM shift_swap_proposals WHERE id=?').get(t.id))fail('Identificativo già utilizzato.');
    const active=prepare("SELECT * FROM shift_swap_threads WHERE (a_id=? OR b_id=?) AND status IN ('pending','agreed','approved')").all(id,id).filter(t=>!expired(t)).length;
    if(active>=30)fail('Limite di trattative raggiunto.');
    const competing=prepare("SELECT * FROM shift_swap_threads WHERE ((a_id=? AND b_id=?) OR (a_id=? AND b_id=?)) AND status IN ('pending','agreed','approved')").all(id,v.peer.id,v.peer.id,id).filter(t=>!expired(t));
    if(competing.some(t=>parse(t.exchanges_json).some(x=>v.exchanges.some(y=>datesOf(x).some(date=>datesOf(y).includes(date))))))fail('Hai già una trattativa con questo collega per una delle giornate. Apri I miei cambi.');
    prepare("INSERT INTO shift_swap_threads(id,a_id,b_id,offer_id,origin,revision,author_id,sender_id,status,exchanges_json) VALUES(?,?,?,?,?,1,?,?,'pending',?)").run(t.id,t.a_id,t.b_id,v.offerId,v.origin,id,t.sender_id,JSON.stringify(v.exchanges));
   }else{
    const changed=prepare("UPDATE shift_swap_threads SET revision=revision+1,author_id=?,exchanges_json=?,cc_allowed=0,mail_sent=0,outcome_a=NULL,outcome_b=NULL,confirm_a=NULL,confirm_b=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? AND status='pending'").run(id,JSON.stringify(v.exchanges),t.id,body.revision);
    if(changed.changes!==1)fail('La revisione non è più corrente.');
   }
   const next=get(t.id);
   prepare('INSERT INTO shift_swap_thread_revisions(thread_id,revision,author_id,operation_id,input_hash,exchanges_json) VALUES(?,?,?,?,?,?)').run(next.id,next.revision,id,operation,fingerprint,next.exchanges_json);
   addEvent(next,id,v.prior?'counter':'proposed');return view(id,next);
  })();
 }
 function bucket(t,id){
  if(expired(t)||['completed','rejected','cancelled','refused'].includes(t.status))return 'closed';
  if(t.status==='pending')return t.author_id!==id?'todo':'active';
  if(['agreed','approved'].includes(t.status))return t.sender_id===id?'todo':'active';
  return 'active';
 }
 // Only the authenticated participant's previously confirmed choices are reused.
 function ownConfirmedOptions(t,id){
  const confirmation=t['confirm_'+side(t,id)];
  return confirmation?parse(confirmation).options||{}:{};
 }
 function view(id,t){
  const peer=enabled(peerId(t,id));if(!compatibleProfiles(enabled(id),peer))fail('Pratica non disponibile.',404);
  const exchanges=parse(t.exchanges_json),s=side(t,id);
  let comparison=null;
  if(['pending','agreed','approved'].includes(t.status)&&!expired(t)&&exchanges.every(complete))try{const p=plan(t,id,exchanges,ownConfirmedOptions(t,id),true);comparison={impact:p.impact,months:p.months};}catch(e){if(!e.swapStatus)throw e;}
  return {id:t.id,revision:t.revision,assignment_changed:assignmentChanged(t,exchanges),peer:{key:contactKey(peer.id),...name(peer)},origin:t.origin,status:expired(t)?'expired':t.status,bucket:bucket(t,id),mine_author:t.author_id===id,sender:t.sender_id===id,sender_name:name(enabled(t.sender_id)).name,complete:exchanges.every(complete),exchanges:exchanges.map(x=>orient(t,x,id)),comparison,allowance_items:allowanceItems,offer_id:t.offer_id||null,mail_sent:!!t.mail_sent,cc_allowed:!!t.cc_allowed,outcome:t['outcome_'+s],other_outcome:t['outcome_'+other(s)],confirmed:t.status==='completed'||!!t['confirm_'+s],other_confirmed:t.status==='completed'||!!t['confirm_'+other(s)],created_at:t.updated_at};
 }
 function list(id){
  const me=assertMe(id);
  return prepare('SELECT * FROM shift_swap_threads WHERE a_id=? OR b_id=? ORDER BY updated_at DESC,id').all(id,id).filter(t=>compatibleProfiles(me,enabled(peerId(t,id)))).map(t=>view(id,t));
 }
 function action(id,tid,body){
  return db.transaction(()=>{
   const t=thread(id,tid),s=side(t,id),x=parse(t.exchanges_json);
   if(body.revision!==t.revision)fail('La revisione è cambiata. Riapri la pratica.');
   if(expired(t))fail('Una delle giornate è trascorsa.');
   const a=body.action;
   if(assignmentChanged(t,x)){
    if(a!=='cancel')fail(assignmentChangedMessage,409);
    prepare("UPDATE shift_swap_threads SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(t.id);
    const next=get(t.id);addEvent(next,id,'cancel');return view(id,next);
   }
   if(a==='accept'){
    if(t.status==='agreed'&&t.author_id!==id)return view(id,t);
    if(t.status!=='pending'||t.author_id===id||!x.every(complete))fail('La proposta deve essere completa e accettata dal destinatario.');
    checkAll(t,x);
    if(t.offer_id){
     const r=req(t.offer_id),offer=r&&parse(r.offer_json),wanted=r&&activeWanted(r,offer),rs=r?.owner_id===t.a_id?'a':'b',ps=other(rs);if(!r||r.status!=='open'||!wanted||!d.current(r.owner_id,offer,parse(r.source_json))||!x.some(pair=>pair[rs+'_date']===offer.from&&wantedMatches(offer,wanted,pair[ps].offer)))fail('L’offerta non è più disponibile.');
     if(prepare("SELECT 1 FROM shift_swap_threads WHERE offer_id=? AND id<>? AND status IN ('agreed','approved','completed')").get(r.id,t.id))fail('L’offerta è già stata accettata.');
     prepare("UPDATE shift_swap_requests SET status='closed' WHERE id=?").run(r.id);
     prepare("UPDATE shift_swap_threads SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE offer_id=? AND id<>? AND status='pending'").run(r.id,t.id);
     prepare("UPDATE shift_swap_proposals SET status='rejected' WHERE request_id=? AND status='pending'").run(r.id);
    }
    prepare("UPDATE shift_swap_threads SET status='agreed',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(t.id);
   }else if(a==='reject'||a==='cancel'){
    if(t.status==='pending'){
     if(a==='reject'&&t.author_id===id||a==='cancel'&&t.author_id!==id)fail('Azione non autorizzata.',403);
    }else if(a!=='cancel'||t.status!=='agreed'||t.mail_sent||t.outcome_a||t.outcome_b)fail('Pratica non modificabile.');
    prepare('UPDATE shift_swap_threads SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(a==='reject'?'rejected':'cancelled',t.id);
   }else if(a==='cc_allow'||a==='cc_revoke'){
    if(t.status!=='agreed'||t.mail_sent||id===t.sender_id)fail('Autorizzazione Cc non modificabile.',403);
    prepare('UPDATE shift_swap_threads SET cc_allowed=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(a==='cc_allow'?1:0,t.id);
   }else if(['mail_sent','company_yes','company_no'].includes(a)){
    fail('Procedura aggiornata: apri il nuovo riepilogo e usa la conferma unica dopo l’email.',410);
   }else fail('Azione non valida.',400);
   const next=get(t.id);addEvent(next,id,a);return view(id,next);
  })();
 }
 const civil=date=>date.slice(8,10)+'/'+date.slice(5,7)+'/'+date.slice(0,4);
 const describe=o=>o.kind==='comp_rest'?'RC':o.kind==='rest'?'R':isPendingAssignment(o)?assignmentDescription(o.code):o.code+' ('+o.start_time+'–'+o.end_time+')';
 function publicChanges(t){
  const names=[name(enabled(t.a_id)).name,name(enabled(t.b_id)).name];
  return parse(t.exchanges_json).flatMap(x=>{
   const a=x.a.offer,b=x.b.offer;
   const row=(date,af,at,bf,bt)=>{const people=[{name:names[0],before:describe(af),after:describe(at)},{name:names[1],before:describe(bf),after:describe(bt)}];return {date,people:t.sender_id===t.a_id?people:people.reverse()};};
   return x.a_date===x.b_date?[row(x.a_date,a,b,b,a)]:[row(x.a_date,a,x.a_rest.offer,x.b_rest.offer,a),row(x.b_date,x.a_rest.offer,b,b,x.b_rest.offer)];
  }).sort((a,b)=>a.date.localeCompare(b.date));
 }
 function mail(id,tid){
  const t=thread(id,tid);
  if(t.sender_id!==id||!['agreed','approved'].includes(t.status)||expired(t))fail('Bozza non disponibile.',403);
  if(assignmentChanged(t))fail(assignmentChangedMessage,409);
  const blocks=publicChanges(t),count=parse(t.exchanges_json).length;
  const dates=blocks.map(x=>civil(x.date));
  const dateLabel=dates.length===2&&dates[0].slice(3)===dates[1].slice(3)?dates[0].slice(0,2)+' e '+dates[1]:dates.join(' e ');
  let cc='';
  if(t.cc_allowed){const value=prepare('SELECT email FROM users WHERE id=?').get(peerId(t,id))?.email;if(typeof value!=='string'||value.length>254||!/^[^\s@,;<>?&#%]+@[^\s@,;<>?&#%]+\.[^\s@,;<>?&#%]+$/.test(value))fail('Indirizzo Cc non valido.');cc=value;}
  const peer=name(enabled(peerId(t,id))).name,sender=name(enabled(id)).name;
  const opening=(count===1?'si richiede il cambio turno con il collega ':'si richiedono i seguenti cambi turno con il collega ')+peer+(cc?', in copia.':'.');
  const body=['Buongiorno,','',opening,'',...blocks.flatMap(b=>[civil(b.date),...b.people.map(p=>p.name+': da '+p.before+' a '+p.after),'']),'Grazie,',sender].join('\r\n');
  return {to:'cambioturno@alilaguna.it',cc,subject:count===1?'Richiesta cambio turno | '+dateLabel:'Richiesta cambi turno | '+count+' cambi',body};
 }
 function finalPlans(t,id,body){
  if(t.sender_id!==id)fail('Conferma riservata al collega incaricato dell’email.',403);
  if(t.revision!==body.revision)fail('La revisione è cambiata. Riapri la pratica.');
  if(!['agreed','approved'].includes(t.status)||expired(t)||!canCalendar(t.a_id)||!canCalendar(t.b_id))fail('Accordo o consensi non più validi. Nessun calendario aggiornato.');
  const x=parse(t.exchanges_json);
  if(assignmentChanged(t,x))fail(assignmentChangedMessage,409);
  // Only the sender may edit their own options; the other account's choices
  // come exclusively from its previously authenticated confirmation, if any.
  const own=body.options===undefined?ownConfirmedOptions(t,id):body.options;
  const aOptions=t.a_id===id?own:ownConfirmedOptions(t,t.a_id);
  const bOptions=t.b_id===id?own:ownConfirmedOptions(t,t.b_id);
  const a=plan(t,t.a_id,x,aOptions),b=plan(t,t.b_id,x,bOptions);
  return {x,a,b,own,token:createHmac('sha256',getJwtSecret()).update('shift-swaps/final-confirmation/v1/').update(reviewToken([t.id,t.revision,t.sender_id,a.token,b.token])).digest('hex')};
 }
 function calendarPreview(id,tid,body={}){
  const t=thread(id,tid),p=finalPlans(t,id,body),own=id===t.a_id?p.a:p.b;
  return {token:p.token,options:p.own,impact:own.impact,months:own.months,allowance_items:own.allowance_items,days:publicChanges(t),changes:own.items.map(c=>({date:c.row.shift_date,from:c.row.code,to:c.next.code,kind:c.next.kind,start:c.next.start_time,end:c.next.end_time,paid_minutes:c.next.paid_minutes,extras:parse(c.next.extras_json),series_exception:!!c.row.series_id}))};
 }
 function apply(id,tid,body){
  let applied=null;
  const result=db.transaction(()=>{
   const t=thread(id,tid);
   if(t.sender_id!==id)fail('Conferma riservata al collega incaricato dell’email.',403);
   if(t.revision!==body.revision)fail('Revisione non corrente.');
   if(body.email_confirmed!==true)fail('Dichiara esplicitamente di aver inviato l’email.',400);
   if(t.status==='completed')return view(id,t);
   const p=finalPlans(t,id,body);
   if(p.token!==body.token)fail('I calendari sono cambiati. Riapri il riepilogo. Nessuna giornata aggiornata.');
   const dates=p.x.flatMap(datesOf).sort(),from=addDays(dates[0],-2),to=addDays(dates.at(-1),2);
   materializeRules(user(t.a_id),from,to);materializeRules(user(t.b_id),from,to);
   const final=finalPlans(t,id,body);
   if(final.token!==p.token)fail('Il calendario è cambiato durante la preparazione. Nessuna giornata aggiornata.');
   const update=prepare('UPDATE personal_shifts SET kind=?,code=?,start_time=?,end_time=?,paid_minutes=?,break_start=NULL,break_end=NULL,extras_json=?,color=?,series_id=NULL WHERE id=? AND user_id=?');
   for(const [uid,planned] of [[t.a_id,final.a],[t.b_id,final.b]])for(const {row,next:change} of planned.items){
    if(row.series_id)prepare('INSERT OR IGNORE INTO shift_recurrence_exceptions(series_id,shift_date) VALUES(?,?)').run(row.series_id,row.shift_date);
    if(update.run(change.kind,change.code,change.start_time,change.end_time,change.paid_minutes,change.extras_json,change.color,row.id,uid).changes!==1)fail('Giornata modificata durante il salvataggio.');
   }
   prepare("UPDATE shift_swap_threads SET status='completed',mail_sent=1,confirm_a=NULL,confirm_b=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(t.id);
   addEvent(get(t.id),id,'calendar_applied');applied=[t.a_id,t.b_id];return view(id,get(t.id));
  })();
  if(applied)for(const uid of applied)syncAutoRosterAfterCalendar(uid);
  return result;
 }
 function activity(id){
  const me=assertMe(id),visible=new Map();
  const threads=prepare('SELECT * FROM shift_swap_threads WHERE a_id=? OR b_id=?').all(id,id).filter(t=>compatibleProfiles(me,enabled(peerId(t,id))));
  for(const t of threads)visible.set(t.id,t);
  const events=prepare('SELECT e.*,EXISTS(SELECT 1 FROM shift_swap_thread_reads r WHERE r.user_id=? AND r.event_id=e.id) AS is_read FROM shift_swap_thread_events e JOIN shift_swap_threads t ON t.id=e.thread_id WHERE (t.a_id=? OR t.b_id=?) AND e.actor_id<>? ORDER BY e.id DESC LIMIT 200').all(id,id,id,id).filter(e=>visible.has(e.thread_id));
  return {actions:threads.filter(t=>bucket(t,id)==='todo').length,events:events.map(e=>({id:e.id,thread_id:e.thread_id,type:e.event_type,created_at:e.created_at,read:!!e.is_read,detail:(()=>{const n=parse(visible.get(e.thread_id).exchanges_json).length;return n+' '+(n===1?'cambio':'cambi');})()}))};
 }
 return {get,thread,view,list,ownRows,visiblePeers,peerRows,preview,save,action,mail,calendarPreview,apply,activity,locked:validBundleLocks,contactKey};
}
