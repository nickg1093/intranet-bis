import db from '../config/database.js';
import { createHash, randomUUID } from 'node:crypto';
import { swapConsent } from './shift-swaps-privacy.service.js';
import { privacyState } from './privacy.js';
import { normalizeOffer, normalizeWanted, compatibleProfiles, wantedMatches, mutualMatch, todayRome, days, workRow, calendarScreen, estimate, interval } from './shift-matching.service.js';
import { addDays, minutes, validateShift } from './shift-math.js';
import { suggestedAllowances, allowanceIds } from './shift-allowances.service.js';
import { shiftTemplate } from './shift-catalog.service.js';
import { materializeRules } from '../routes/shifts.routes.js';
const parse=JSON.parse;
export const fail=(message,status=409)=>{throw Object.assign(new Error(message),{swapStatus:status});};
const user=id=>db.prepare('SELECT id,nome,cognome,professional_role,group_name,active,verified,approved_at FROM users WHERE id=?').get(id);
const enabled=id=>{const u=user(id);return u?.active===1&&u.verified===1&&u.approved_at&&swapConsent(id).choice==='accept'&&['captain','sailor'].includes(u.professional_role)?u:null;};
const canCalendar=id=>privacyState(id).calendar.choice==='accept';
const prefs=id=>db.prepare('SELECT matching,calendar_check FROM shift_swap_preferences WHERE user_id=?').get(id)||{matching:0,calendar_check:0};
const name=u=>({name:u.nome+' '+u.cognome,qualification:u.professional_role});
const req=id=>db.prepare('SELECT * FROM shift_swap_requests WHERE id=?').get(id);
const prop=id=>db.prepare('SELECT * FROM shift_swap_proposals WHERE id=?').get(id);
const event=(r,p,a,t)=>db.prepare('INSERT INTO shift_swap_events(request_id,proposal_id,actor_id,event_type) VALUES(?,?,?,?)').run(r,p,a,t);
const hash=row=>createHash('sha256').update(JSON.stringify([row.id,row.shift_date,row.code,row.kind,row.start_time,row.end_time,row.paid_minutes,row.series_id])).digest('hex');
const rows=(id,from,to)=>db.prepare('SELECT * FROM personal_shifts WHERE user_id=? AND shift_date BETWEEN ? AND ? ORDER BY shift_date,id').all(id,from,to);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const reviewToken=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const checkReview=(body,expected)=>{if(body.review_token!=null&&body.review_token!==expected)fail('I dati del turno sono cambiati dopo il riepilogo. Controlla di nuovo prima di confermare.');};
const inputHash=body=>createHash('sha256').update(JSON.stringify(canonical({offer:body.offer,wanted:body.wanted,calendar:body.calendar===true,...(body.rest_confirmed===true?{rest_confirmed:true}:{})}))).digest('hex');
const matchesRow=(row,offer)=>row&&row.kind===offer.kind&&row.shift_date>=offer.from&&row.shift_date<=offer.to&&(offer.kind==='vacation'||(String(row.code).trim().toUpperCase()===offer.code&&row.start_time===offer.start_time&&row.end_time===offer.end_time&&row.paid_minutes===offer.paid_minutes));

const wantedCurrent=(r,offer)=>{const wanted=parse(r.wanted_json);if(offer.kind==='work'&&!['same','rest'].includes(wanted.mode))return false;return same(normalizeWanted(wanted,offer),wanted);};
const expiredRequest=r=>{const offer=parse(r.offer_json),wanted=parse(r.wanted_json),today=todayRome();return offer.from<=today||!!wanted.to&&wanted.to<=today;};
const publicReq=(r,u)=>({id:r.id,owner:name(u),offer:parse(r.offer_json),wanted:parse(r.wanted_json),status:r.status,expired:expiredRequest(r),stale:r.status==='open'&&!expiredRequest(r)&&(!current(r.owner_id,parse(r.offer_json),parse(r.source_json))||!wantedCurrent(r,parse(r.offer_json)))});
// Calendar offers come exclusively from the authenticated user's rows. The
// preview lists projections without materialising or modifying private data.
function calendarOffer(row,today=todayRome()){
 if(!row||row.kind!=='work'||!validateShift(row))return null;
 const template=normalizeOffer({kind:'work',from:row.shift_date,code:row.code},today);
 if(!template)return null; // arbitrary private/free-text codes are never published
 const actual={...template,start_time:row.start_time,end_time:row.end_time,paid_minutes:row.paid_minutes};
 return same(actual,template)?template:{...actual,calendar_actual:true};
}
export function calendarChoices(id,from,to){
 if(!canCalendar(id))fail('Per leggere i turni personali attiva il consenso Calendario. Puoi usare il catalogo senza attivarlo.',403);
 const today=todayRome();
 if(!validateShift({kind:'vacation',shift_date:from,code:'Ferie',paid_minutes:0,note:''})||
    !validateShift({kind:'vacation',shift_date:to,code:'Ferie',paid_minutes:0,note:''})||
    from>to||to>addDays(from,62)||to>addDays(today,366)||to<=today)fail('Intervallo del calendario non valido (massimo 63 giorni futuri).',400);
 const start=from<=today?addDays(today,1):from;
 const stats={unavailable:0};
 const all=projectedRows(id,start,to,rows(id,start,to),stats).sort((a,b)=>a.shift_date.localeCompare(b.shift_date)||String(a.start_time).localeCompare(String(b.start_time)));
 const byDate=new Map();for(const row of all){if(!byDate.has(row.shift_date))byDate.set(row.shift_date,[]);byDate.get(row.shift_date).push(row);}
 const items=[];
 for(const [date,entries] of byDate){
  const work=entries.filter(x=>x.kind==='work');
  for(const row of work){
   const offer=calendarOffer(row);
   items.push({kind:'work',from:date,to:date,code:offer?.code||row.code,start_time:row.start_time,end_time:row.end_time,paid_minutes:row.paid_minutes,line:offer?.line||'',eligible:!!offer&&entries.length===1,reason:entries.length!==1?'Più voci nella giornata: verifica il calendario.':!offer?'Codice non presente nel prospetto valido per questa data.':'',actual:!!offer?.calendar_actual});
  }
  // Ordinary vacation entries are never a source of company-assigned periods.
 }
 return {items,from:start,to,unavailable_catalog_dates:stats.unavailable};
}
function resolveOffer(id,body){
 if(body.offer?.kind==='vacation'){
  if(body.calendar===true)fail('Le ferie ordinarie del calendario non sono scambiabili. Scegli un periodo aziendale assegnato.',400);
  const offer=normalizeOffer(body.offer);
  if(!offer)fail('Scegli un intero periodo aziendale disponibile e dichiara che ti è stato assegnato.',400);
  return offer;
 }
 if(body.calendar!==true||body.offer?.kind!=='work')return normalizeOffer(body.offer);
 if(!canCalendar(id))fail('Attiva prima il calendario personale.',403);
 const original=normalizeOffer(body.offer);
 if(!original)return null;
 const date=original.from;
 const list=projectedRows(id,date,date,rows(id,date,date));
 if(list.length!==1||list[0].kind!=='work'||String(list[0].code).trim().toUpperCase()!==original.code)fail('Nel calendario non risulta un unico turno con questo codice.');
 const offer=calendarOffer(list[0]);
 if(!offer)fail('Il turno non è presente nel prospetto valido.');
 return offer;
}
function sourceFor(id,offer,useCalendar) {
 if(!useCalendar)return [];
 if(!canCalendar(id))fail('Attiva prima il calendario personale.',403);
 materializeRules(user(id),offer.from,offer.to);
 const found=rows(id,offer.from,offer.to);
 if(offer.kind==='vacation'){
  if(found.length!==days(offer.from,offer.to).length||found.some((r,i)=>r.kind!=='vacation'||r.shift_date!==days(offer.from,offer.to)[i]))fail('Nel calendario non risultano tutte le ferie selezionate.');
 }else if(found.length!==1||found[0].kind!=='work'||String(found[0].code).trim().toUpperCase()!==offer.code||found[0].start_time!==offer.start_time||found[0].end_time!==offer.end_time||found[0].paid_minutes!==offer.paid_minutes)fail('Il turno del calendario non coincide con il prospetto o non è univoco.');
 return found.map(r=>({id:r.id,hash:hash(r)}));
}
function current(id,offer,sources,allowPast=false){
 const dateBasis=allowPast?addDays(offer.from,-1):todayRome();
 if(offer.calendar_actual){
  if(!sources.length||!canCalendar(id))return false;
  const row=db.prepare('SELECT * FROM personal_shifts WHERE user_id=? AND id=?').get(id,sources[0].id);
  if(!same(calendarOffer(row,dateBasis),offer))return false;
 }else if(!same(normalizeOffer(offer,dateBasis),offer))return false;
 if(!sources.length)return true;
 if(!canCalendar(id))return false;
 // New entries in the same day/period also invalidate the original offer.
 const actual=projectedRows(id,offer.from,offer.to,rows(id,offer.from,offer.to));
 return actual.length===sources.length&&sources.every(source=>actual.some(row=>row.id===source.id&&hash(row)===source.hash))&&actual.every(row=>matchesRow(row,offer));
}
function restCheck(id,date,linked,declared){
 if(linked){
  if(!canCalendar(id))fail('Consenso calendario non attivo.',403);
  const list=projectedRows(id,date,date,rows(id,date,date));
  if(list.length===1&&list[0].kind==='rest')return;
  if(list.length||linked)fail('Nella data indicata deve risultare un unico riposo ordinario, non un turno o un’assenza.');
 }
 if(!declared)fail('Conferma esplicitamente il riposo ordinario nella seconda giornata.',400);
}
function validateNewWanted(id,offer,wanted,body){
 if(offer.kind!=='work')return;
 if(!['same','rest'].includes(wanted.mode))fail('Scegli cambio turno nella stessa giornata o cambio riposo.',400);
 if(wanted.mode==='rest')restCheck(id,wanted.from,body.calendar===true,body.rest_confirmed===true);
}
function validateRestProposal(id,r,offer,original,body){
 if(offer.kind!=='work'||offer.from===original.from)return;
 const w=parse(r.wanted_json);
 if(w.mode!=='rest')fail('Richiesta precedente: ripubblicala come cambio riposo.',409);
 restCheck(r.owner_id,offer.from,parse(r.source_json).length>0,true);
 restCheck(id,original.from,body.calendar===true,body.rest_confirmed===true);
}
function pair(r,p,allowPast=false){
 const a=enabled(r.owner_id),b=enabled(p.proposer_id),off= parse(r.offer_json),inc=parse(p.offer_json);
 if(!compatibleProfiles(a,b)||(!allowPast&&!wantedCurrent(r,off))||!current(a.id,off,parse(r.source_json),allowPast)||!current(b.id,inc,parse(p.source_json),allowPast)||!wantedMatches(off,parse(r.wanted_json),inc))fail('Richiesta non più compatibile, scaduta o modificata.');
 if(!allowPast&&off.kind==='work'&&off.from!==inc.from){if(parse(r.wanted_json).mode!=='rest')fail('Accordo precedente: ripubblica come cambio riposo.');restCheck(a.id,inc.from,parse(r.source_json).length>0,true);restCheck(b.id,off.from,parse(p.source_json).length>0,true);}
 return {a,b,off,inc};
}
function activeLocks(id,except) {
 return db.prepare("SELECT p.id,p.offer_json AS incoming,r.offer_json AS outgoing,r.owner_id FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id WHERE p.status IN ('agreed','approved') AND (r.owner_id=? OR p.proposer_id=?) AND p.id<>?").all(id,id,except||'');
}
const intersects=(a,b)=>{
 if(a.from<=b.to&&b.from<=a.to)return true;
 const asInterval=o=>o.kind==='work'?interval(workRow(o)):[Date.parse(o.from+'T00:00:00Z')/60000,Date.parse(addDays(o.to,1)+'T00:00:00Z')/60000];
 const x=asInterval(a),y=asInterval(b);
 return !!x&&!!y&&x[0]<y[1]&&y[0]<x[1];
};
const locked=(id,off,inc,except)=>activeLocks(id,except).some(l=>[parse(l.incoming),parse(l.outgoing)].some(o=>intersects(o,off)||intersects(o,inc)));

function lockCheck(id,off,inc,except){
 if(locked(id,off,inc,except))fail('Una delle date è già coinvolta in un accordo.');
}
function projectedRows(id,from,to,stored,stats=null){
 const out=[...stored];
 const rules=db.prepare('SELECT * FROM shift_recurrence_rules WHERE user_id=? AND start_date<=? AND (until_date IS NULL OR until_date>=?)').all(id,to,from);
 const excepted=db.prepare('SELECT 1 FROM shift_recurrence_exceptions WHERE series_id=? AND shift_date=?');
 for(const rule of rules){
  const template=parse(rule.template_json);
  for(const date of days(from,to)){
   if(date<rule.start_date||rule.until_date&&date>rule.until_date)continue;
   const delta=(Date.parse(date+'T12:00:00Z')-Date.parse(rule.start_date+'T12:00:00Z'))/86400000;
   if(delta%rule.interval_days||stored.some(r=>r.series_id===rule.series_id&&r.shift_date===date)||excepted.get(rule.series_id,date))continue;
   let row={...template,shift_date:date,id:'projected:'+rule.series_id+':'+date};
   if(rule.follow_catalog&&row.kind==='work'){
    const t=shiftTemplate(row.code,date);if(!t){if(stats)stats.unavailable++;continue;}
    row={...row,start_time:t.inizio,end_time:t.fine,paid_minutes:minutes(t.ore_retribuite)};
   }
   if(validateShift(row))out.push(row);
  }
 }
 return out;
}
function screen(id,off,inc,sources,force=false){
 if(!canCalendar(id)||(!force&&!prefs(id).calendar_check))return {status:'unknown'};
 const from=addDays(inc.from,-2),to=addDays(inc.to,2);
 const stored=rows(id,from,to),projected=projectedRows(id,from,to,stored);
 const sourceIds=sources.map(s=>s.id);
 if(!sourceIds.length){
  const found=projected.filter(r=>matchesRow(r,off));
  if(off.kind==='work'&&found.length===1)sourceIds.push(found[0].id);
  if(off.kind==='vacation'&&found.length===days(off.from,off.to).length)sourceIds.push(...found.map(r=>r.id));
 }
 return calendarScreen(projected,off,inc,sourceIds);
}
function livePending(p){
 const r=req(p.request_id);
 return !!r&&r.status==='open'&&!expiredRequest(r)&&compatibleProfiles(enabled(r.owner_id),enabled(p.proposer_id))&&wantedCurrent(r,parse(r.offer_json))&&current(r.owner_id,parse(r.offer_json),parse(r.source_json))&&current(p.proposer_id,parse(p.offer_json),parse(p.source_json));
}
function validKey(id){if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))fail('Identificativo operazione non valido.',400);return id;}
export function setPrefs(id,body){
 if(typeof body.matching!=='boolean'||typeof body.calendar_check!=='boolean'||(body.calendar_check&&(!body.matching||!canCalendar(id))))fail('Preferenze non valide.',400);
 db.prepare('INSERT INTO shift_swap_preferences(user_id,matching,calendar_check) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET matching=excluded.matching,calendar_check=excluded.calendar_check').run(id,+body.matching,+body.calendar_check);
 return prefs(id);
}
export function createRequest(id,body){
 return db.transaction(()=>{
  const key=validKey(body.id),prior=req(key),fingerprint=inputHash(body);
  if(prior){if(prior.owner_id!==id||prior.input_hash!==fingerprint)fail('Identificativo già utilizzato per un’altra operazione.');return {id:key};}
  const offer=resolveOffer(id,body),wanted=normalizeWanted(body.wanted,offer);
  if(!offer||!wanted)fail('Controlla date, turno e preferenze.',400);
 validateNewWanted(id,offer,wanted,body);
  checkReview(body,reviewToken({offer,wanted}));
  const source=sourceFor(id,offer,body.calendar===true);
  lockCheck(id,offer,offer);
  if(db.prepare("SELECT * FROM shift_swap_requests WHERE owner_id=? AND status='open'").all(id).filter(x=>!expiredRequest(x)&&current(id,parse(x.offer_json),parse(x.source_json))).length>=30)fail('Limite di richieste aperte raggiunto.');
  if(db.prepare("SELECT * FROM shift_swap_requests WHERE owner_id=? AND status='open'").all(id).some(x=>!expiredRequest(x)&&current(id,parse(x.offer_json),parse(x.source_json))&&intersects(parse(x.offer_json),offer)))fail('Esiste già una richiesta per questo periodo.');
  db.prepare("INSERT INTO shift_swap_requests(id,owner_id,offer_json,wanted_json,source_json,input_hash,status) VALUES(?,?,?,?,?,?,'open')").run(key,id,JSON.stringify(offer),JSON.stringify(wanted),JSON.stringify(source),fingerprint);
  event(key,null,id,'published');return {id:key};
 })();
}
function validatePreviewSource(id,body,offer){
 if(body.calendar!==true||offer.kind!=='vacation')return;
 if(!canCalendar(id))fail('Attiva prima il calendario personale.',403);
 const list=projectedRows(id,offer.from,offer.to,rows(id,offer.from,offer.to));
 if(list.length!==days(offer.from,offer.to).length||list.some(r=>r.kind!=='vacation')||new Set(list.map(r=>r.shift_date)).size!==list.length)fail('Nel calendario non risultano tutte le ferie selezionate.');
}
export function searchRequests(id,body){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 const offer=resolveOffer(id,body),wanted=normalizeWanted(body.wanted,offer);
 if(!offer||!wanted)fail('Controlla date, turno e preferenze.',400);
 validateNewWanted(id,offer,wanted,body);
 const list=board(id).board.filter(r=>mutualMatch({offer,wanted},r)&&!locked(id,offer,r.offer)&&screen(id,offer,r.offer,[]).status==='unknown');
 return {items:list};
}
export function previewRequest(id,body){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 const offer=resolveOffer(id,body),wanted=normalizeWanted(body.wanted,offer);
 if(!offer||!wanted)fail('Controlla date, turno e preferenze.',400);
 validateNewWanted(id,offer,wanted,body);
 validatePreviewSource(id,body,offer);
 lockCheck(id,offer,offer);
 return {offer,wanted,offered:estimate(offer,me.professional_role),review_token:reviewToken({offer,wanted})};
}
export function previewProposal(id,rid,body){
 const r=req(rid),me=enabled(id);
 if(!r||r.owner_id===id||r.status!=='open'||!compatibleProfiles(me,enabled(r.owner_id)))fail('Richiesta non disponibile.',404);
 const offer=resolveOffer(id,body),original=parse(r.offer_json);
 if(!offer||!wantedCurrent(r,original)||!wantedMatches(original,parse(r.wanted_json),offer)||!current(r.owner_id,original,parse(r.source_json)))fail('Proposta non compatibile.',400);
 validateRestProposal(id,r,offer,original,body);
 validatePreviewSource(id,body,offer);
 lockCheck(id,offer,original);lockCheck(r.owner_id,original,offer);
 if(screen(id,offer,original,[]).status!=='unknown')fail('Possibile conflitto o riposo insufficiente nel tuo calendario.');
 return {offer,offered:estimate(offer,me.professional_role),incoming:estimate(original,me.professional_role),review_token:reviewToken({offer,original,rid})};
}
export function propose(id,rid,body){
 return db.transaction(()=>{
  const key=validKey(body.id),prior=prop(key),fingerprint=inputHash(body);
  if(prior){if(prior.proposer_id!==id||prior.request_id!==rid||prior.input_hash!==fingerprint)fail('Identificativo già utilizzato per un’altra operazione.');return {id:key};}
  const r=req(rid);
  if(!r||r.owner_id===id||r.status!=='open'||!compatibleProfiles(enabled(id),enabled(r.owner_id)))fail('Richiesta non disponibile.',404);
  const offer=resolveOffer(id,body),original=parse(r.offer_json);
  if(!offer||!wantedCurrent(r,original)||!wantedMatches(original,parse(r.wanted_json),offer)||!current(r.owner_id,original,parse(r.source_json)))fail('Proposta non compatibile.',400);
 validateRestProposal(id,r,offer,original,body);
  checkReview(body,reviewToken({offer,original,rid}));
  const source=sourceFor(id,offer,body.calendar===true);
  if(screen(id,offer,original,source).status!=='unknown')fail('Possibile conflitto o riposo insufficiente nel tuo calendario.');
  lockCheck(id,offer,original);lockCheck(r.owner_id,original,offer);
  const previous=db.prepare("SELECT * FROM shift_swap_proposals WHERE request_id=? AND proposer_id=? AND status='pending'").all(rid,id);
  if(previous.some(livePending))fail('Hai già inviato una proposta.');
  // A stale proposal can be replaced without silently deleting its history.
  for(const old of previous){db.prepare("UPDATE shift_swap_proposals SET status='withdrawn' WHERE id=?").run(old.id);event(rid,old.id,id,'superseded');}
  if(db.prepare("SELECT * FROM shift_swap_proposals WHERE proposer_id=? AND status='pending'").all(id).filter(livePending).length>=30)fail('Limite di proposte raggiunto.');
  db.prepare("INSERT INTO shift_swap_proposals(id,request_id,proposer_id,offer_json,source_json,input_hash,status) VALUES(?,?,?,?,?,?,'pending')").run(key,rid,id,JSON.stringify(offer),JSON.stringify(source),fingerprint);
  event(rid,key,id,'proposed');return {id:key};
 })();
}
export function cancelRequest(id,rid){
 return db.transaction(()=>{
  const r=req(rid);if(!r||r.owner_id!==id)fail('Richiesta non trovata.',404);
  if(r.status==='cancelled')return {ok:true};
  if(r.status!=='open')fail('Non puoi annullare una richiesta già concordata.');
  db.prepare("UPDATE shift_swap_requests SET status='cancelled' WHERE id=?").run(rid);
  db.prepare("UPDATE shift_swap_proposals SET status='withdrawn' WHERE request_id=? AND status='pending'").run(rid);
  event(rid,null,id,'cancelled');return {ok:true};
 })();
}
export function proposalAction(id,pid,action){
 return db.transaction(()=>{
  const p=prop(pid),r=p&&req(p.request_id);
  if(!r||![r.owner_id,p.proposer_id].includes(id))fail('Proposta non trovata.',404);
  const owner=r.owner_id===id;
  if(action==='accept'){
   if(!owner)fail('Solo il destinatario può accettare.',403);
   if(['agreed','approved','refused'].includes(p.status))return {ok:true};
   if(p.status!=='pending'||r.status!=='open')fail('Proposta non più disponibile.');
   const {a,b,off,inc}=pair(r,p);
   lockCheck(a.id,off,inc,pid);lockCheck(b.id,inc,off,pid);
   if([screen(a.id,off,inc,parse(r.source_json)),screen(b.id,inc,off,parse(p.source_json))].some(x=>x.status!=='unknown'))fail('Possibile sovrapposizione o riposo insufficiente: verifica il calendario prima di riprovare.');
   db.prepare("UPDATE shift_swap_proposals SET status='agreed' WHERE id=?").run(pid);
   db.prepare("UPDATE shift_swap_requests SET status='agreed' WHERE id=?").run(r.id);
   db.prepare("UPDATE shift_swap_proposals SET status='rejected' WHERE request_id=? AND id<>? AND status='pending'").run(r.id,pid);
  }else if(action==='reject'||action==='withdraw'){
   const status=action==='reject'?'rejected':'withdrawn';
   if((action==='reject')!==owner)fail('Operazione non autorizzata.',403);
   if(p.status===status)return {ok:true};
   if(p.status!=='pending')fail('La proposta non è più in attesa.');
   db.prepare('UPDATE shift_swap_proposals SET status=? WHERE id=?').run(status,pid);
  }else if(action==='cancel_agreement'){
   if(p.status==='withdrawn'&&r.status==='cancelled')return {ok:true};
   if(p.status!=='agreed'||p.owner_outcome||p.proposer_outcome)fail('Non puoi ritirare un accordo dopo la registrazione di un esito aziendale.');
   db.prepare("UPDATE shift_swap_proposals SET status='withdrawn' WHERE id=?").run(pid);
   db.prepare("UPDATE shift_swap_requests SET status='cancelled' WHERE id=?").run(r.id);
  }else if(action==='company_yes'||action==='company_no'){
   const value=action==='company_yes'?'yes':'no',field=owner?'owner_outcome':'proposer_outcome';
   if(p[field]===value)return {ok:true};
   if(p.status!=='agreed'||p[field])fail('Esito già registrato o accordo non disponibile.');
   // Record the declared real-world outcome even if the personal calendar
   // has meanwhile been edited. Calendar application remains independently checked.
   if(value==='yes'&&(!enabled(r.owner_id)||!enabled(p.proposer_id)))fail('Partecipante non più abilitato.');
   if(value==='yes'&&parse(r.offer_json).kind==='vacation'&&!wantedMatches(parse(r.offer_json),parse(r.wanted_json),parse(p.offer_json)))fail('Accordo ferie precedente o periodo non più valido: verifica con l’ufficio, non registrare un nuovo esito nella BETA.');
   db.prepare('UPDATE shift_swap_proposals SET '+field+'=? WHERE id=?').run(value,pid);
   const latest=prop(pid);
   if(value==='no'||(latest.owner_outcome==='yes'&&latest.proposer_outcome==='yes')){
    db.prepare('UPDATE shift_swap_proposals SET status=? WHERE id=?').run(value==='no'?'refused':'approved',pid);
    db.prepare("UPDATE shift_swap_requests SET status='closed' WHERE id=?").run(r.id);
   }
  }else fail('Azione non valida.',400);
  event(r.id,pid,id,action);return {ok:true};
 })();
}
function calendarPlan(id,pid){
 const p=prop(pid),r=p&&req(p.request_id);
 if(!r||![r.owner_id,p.proposer_id].includes(id))fail('Proposta non trovata.',404);
 const own=r.owner_id===id,field=own?'owner_applied':'proposer_applied';
 if(p[field])return {already:true,p,r,field};
 if(p.status!=='approved'||!canCalendar(id))fail('Servono esito aziendale positivo di entrambi e consenso calendario.');
 const original=parse(own?r.offer_json:p.offer_json),incoming=parse(own?p.offer_json:r.offer_json);
 if(original.kind!=='work'||incoming.kind!=='work')fail('Ferie programmate: verifica il nuovo prospetto e aggiorna manualmente le singole giornate.');
 if(original.from<=todayRome()||incoming.from<=todayRome())fail('Date già iniziate: aggiorna manualmente il calendario.');
 if(incoming.calendar_actual)fail('Il turno ricevuto ha orari personali diversi dal prospetto: aggiorna manualmente dopo verifica.');
 if(!same(normalizeOffer(incoming),incoming))fail('Prospetto modificato: aggiorna manualmente dopo verifica.');
 let sources=parse(own?r.source_json:p.source_json);
 if(!sources.length)sources=sourceFor(id,original,true);
 if(!current(id,original,sources,true))fail('Il turno originale è cambiato: aggiorna manualmente il calendario.');
 materializeRules(user(id),original.from,original.to);
 materializeRules(user(id),addDays(incoming.from,-2),addDays(incoming.to,2));
 const originalRows=rows(id,original.from,original.to);
 const row=originalRows.find(x=>x.id===sources[0]?.id);
 if(!row||originalRows.length!==1)fail('Occorrenza originale non univoca.');
 if(screen(id,original,incoming,sources,true).status!=='unknown')fail('Conflitto nel calendario: modifica manualmente dopo verifica.');
 let target=row;
 if(original.from!==incoming.from){
  const destination=rows(id,incoming.from,incoming.to);
  if(destination.length!==1||destination[0].kind!=='rest')fail('Lo scambio tra date può essere aggiornato automaticamente soltanto se esiste un unico riposo ordinario nella data di destinazione.');
  target=destination[0];
 }
 const changes=target.id===row.id?[{row,kind:'work',incoming}]:[{row,kind:'rest'},{row:target,kind:'work',incoming}];
 const token=createHash('sha256').update(JSON.stringify([pid,id,...changes.map(c=>[hash(c.row),c.kind,c.incoming||null])])).digest('hex');
 return {p,r,field,changes,token};
}
export function previewCalendar(id,pid){
 return db.transaction(()=>{
  const plan=calendarPlan(id,pid);
  if(plan.already)return {already:true};
  return {token:plan.token,changes:plan.changes.map(c=>({date:c.row.shift_date,from:c.row.code,to:c.kind==='rest'?'Riposo':c.incoming.code,previous_start:c.row.start_time,previous_end:c.row.end_time,start:c.kind==='rest'?null:c.incoming.start_time,end:c.kind==='rest'?null:c.incoming.end_time}))};
 })();
}
export function applyCalendar(id,pid,token){
 return db.transaction(()=>{
  const plan=calendarPlan(id,pid);
  if(plan.already)return {ok:true};
  const {p,r,field,changes}=plan;
  if(typeof token!=='string'||token!==plan.token)fail('Il calendario è cambiato o manca l’anteprima. Riapri la verifica prima di confermare.');
  for(const c of changes){
   const row=c.row;
   if(row.series_id&&db.prepare('SELECT 1 FROM shift_recurrence_rules WHERE series_id=? AND user_id=?').get(row.series_id,id))db.prepare('INSERT OR IGNORE INTO shift_recurrence_exceptions(series_id,shift_date) VALUES(?,?)').run(row.series_id,row.shift_date);
   if(c.kind==='rest'){
    const extras=Object.fromEntries([...allowanceIds].map(k=>[k,0]));
    db.prepare("UPDATE personal_shifts SET kind='rest',code='Riposo',start_time='00:00',end_time='00:00',paid_minutes=0,break_start=NULL,break_end=NULL,extras_json=?,series_id=NULL WHERE id=? AND user_id=?").run(JSON.stringify(extras),row.id,id);
   }else{
    const incoming=c.incoming;
    const extras={...suggestedAllowances({code:incoming.code,date:incoming.from,qualification:user(id).professional_role,paidMinutes:incoming.paid_minutes,template:shiftTemplate(incoming.code,incoming.from)}),__auto:1};
    db.prepare("UPDATE personal_shifts SET kind='work',code=?,start_time=?,end_time=?,paid_minutes=?,break_start=NULL,break_end=NULL,extras_json=?,series_id=NULL WHERE id=? AND user_id=?").run(incoming.code,incoming.start_time,incoming.end_time,incoming.paid_minutes,JSON.stringify(extras),row.id,id);
   }
  }
  db.prepare('UPDATE shift_swap_proposals SET '+field+'=1 WHERE id=?').run(pid);
  event(r.id,pid,id,'calendar_applied');return {ok:true};
 })();
}
export function board(id){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 const own=db.prepare('SELECT * FROM shift_swap_requests WHERE owner_id=? ORDER BY created_at DESC LIMIT 100').all(id);
 const requests=db.prepare("SELECT r.* FROM shift_swap_requests r JOIN users u ON u.id=r.owner_id WHERE r.status='open' AND r.owner_id<>? AND u.active=1 AND u.verified=1 AND u.approved_at IS NOT NULL AND u.professional_role=? AND lower(trim(coalesce(u.group_name,'')))=lower(trim(coalesce(?,''))) AND json_extract(r.offer_json,'$.from')>? AND (json_extract(r.wanted_json,'$.to') IS NULL OR json_extract(r.wanted_json,'$.to')>?) ORDER BY r.created_at DESC,r.id LIMIT 500").all(id,me.professional_role,me.group_name,todayRome(),todayRome());
 const available=requests.filter(r=>!expiredRequest(r)&&wantedCurrent(r,parse(r.offer_json))&&compatibleProfiles(me,enabled(r.owner_id))&&current(r.owner_id,parse(r.offer_json),parse(r.source_json))&&!locked(r.owner_id,parse(r.offer_json),parse(r.offer_json)));
 const myOpen=own.filter(r=>r.status==='open'&&!expiredRequest(r)&&wantedCurrent(r,parse(r.offer_json))&&current(id,parse(r.offer_json),parse(r.source_json))&&!locked(id,parse(r.offer_json),parse(r.offer_json)));
 const matches=prefs(id).matching?available.filter(r=>myOpen.some(m=>mutualMatch({offer:parse(m.offer_json),wanted:parse(m.wanted_json)},{offer:parse(r.offer_json),wanted:parse(r.wanted_json)})&&!locked(id,parse(m.offer_json),parse(r.offer_json))&&!locked(r.owner_id,parse(r.offer_json),parse(m.offer_json))&&screen(id,parse(m.offer_json),parse(r.offer_json),parse(m.source_json)).status==='unknown'&&screen(r.owner_id,parse(r.offer_json),parse(m.offer_json),parse(r.source_json)).status==='unknown')):[];
 const proposals=db.prepare('SELECT p.* FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id WHERE r.owner_id=? OR p.proposer_id=? ORDER BY p.created_at DESC LIMIT 200').all(id,id).flatMap(p=>{
  const r=req(p.request_id),a=enabled(r.owner_id),b=enabled(p.proposer_id);
  if(!a||!b)return [];
  const isOwner=r.owner_id===id,off=parse(isOwner?r.offer_json:p.offer_json),inc=parse(isOwner?p.offer_json:r.offer_json);
  return [{id:p.id,request_id:r.id,isOwner,owner:name(a),proposer:name(b),offered:off,incoming:inc,status:p.status,own_outcome:isOwner?p.owner_outcome:p.proposer_outcome,other_outcome:isOwner?p.proposer_outcome:p.owner_outcome,applied:!!(isOwner?p.owner_applied:p.proposer_applied),comparison:{offered:estimate(off,me.professional_role),incoming:estimate(inc,me.professional_role)},expired:expiredRequest(r)||inc.from<=todayRome()||off.from<=todayRome(),stale:p.status==='pending'&&!livePending(p),legacyVacation:off.kind==='vacation'&&!wantedMatches(parse(r.offer_json),parse(r.wanted_json),parse(p.offer_json))}];
 });
 return {board:available.map(r=>publicReq(r,enabled(r.owner_id))),compatible:matches.map(r=>publicReq(r,enabled(r.owner_id))),mine:own.map(r=>publicReq(r,me)),proposals,preferences:prefs(id),calendar:canCalendar(id)};
}
