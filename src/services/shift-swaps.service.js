import { makeBundleEngine } from './shift-swap-bundles.service.js';
import { matchesTime } from '../../public/js/shift-swap-time.js';
import { preferredShiftColor } from './user-preferences.js';
import db from '../config/database.js';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { swapConsent, swapPolicy, swapPolicyHash, rosterConsent, rosterPolicy, rosterPolicyHash, recordRosterConsent, contactPolicyHash } from './shift-swaps-privacy.service.js';
import { hasPrivacyConsent, policyHash } from './privacy.js';
import { getJwtSecret } from '../config/security.js';
import { normalizeOffer, normalizeWanted, restDates, isRestKind, restKindAt, exchangeComparison, compatibleProfiles, wantedMatches, mutualMatch, todayRome, days, workRow, calendarScreen, estimate, interval, safetyInterval, romeInstants } from './shift-matching.service.js';
import { addDays, minutes, validateShift, validDate } from './shift-math.js';
import { automaticExtras, extrasOf, totalsWithAllowances, allowanceItems, allowanceIds } from './shift-allowances.service.js';
import { shiftTemplate } from './shift-catalog.service.js';
import { materializeRules } from '../routes/shifts.routes.js';
import { authorization } from './authorization-runtime.js';
// Reuse a bounded set of SQL statements, not authorization or user data.
const statements=new Map();
function prepare(sql){if(statements.has(sql))return statements.get(sql);const stmt=db.prepare(sql);if(statements.size>=96)statements.delete(statements.keys().next().value);statements.set(sql,stmt);return stmt;}
const parse=JSON.parse;
export const fail=(message,status=409)=>{throw Object.assign(new Error(message),{swapStatus:status});};
const user=id=>prepare('SELECT id,nome,cognome,professional_role,active,verified,approved_at FROM users WHERE id=?').get(id);
const enabled=id=>{const u=user(id);return u?.active===1&&u.verified===1&&u.approved_at&&swapConsent(id).choice==='accept'&&['captain','sailor'].includes(u.professional_role)?u:null;};
const canCalendar=id=>hasPrivacyConsent(id,'calendar');
const prefs=id=>prepare('SELECT matching,calendar_check FROM shift_swap_preferences WHERE user_id=?').get(id)||{matching:0,calendar_check:0};
const name=u=>({name:u.nome+' '+u.cognome,qualification:u.professional_role});
const req=id=>prepare('SELECT * FROM shift_swap_requests WHERE id=?').get(id);
const workRequest=r=>!!r&&parse(r.offer_json).kind==='work';
const directMarker=id=>prepare('SELECT * FROM shift_swap_direct WHERE request_id=?').get(id);
const editOperation=id=>prepare('SELECT * FROM shift_swap_edits WHERE id=?').get(id);
const prop=id=>prepare('SELECT * FROM shift_swap_proposals WHERE id=?').get(id);
const event=(r,p,a,t)=>prepare('INSERT INTO shift_swap_events(request_id,proposal_id,actor_id,event_type) VALUES(?,?,?,?)').run(r,p,a,t);
const hash=row=>createHash('sha256').update(JSON.stringify([row.id,row.shift_date,row.code,row.kind,row.start_time,row.end_time,row.paid_minutes,row.series_id])).digest('hex');
const rows=(id,from,to)=>prepare('SELECT * FROM personal_shifts WHERE user_id=? AND shift_date BETWEEN ? AND ? ORDER BY shift_date,id').all(id,from,to);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const reviewToken=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const checkReview=(body,expected)=>{if(body.review_token!=null&&body.review_token!==expected)fail('I dati del turno sono cambiati dopo il riepilogo. Controlla di nuovo prima di confermare.');};
const inputHash=body=>createHash('sha256').update(JSON.stringify(canonical({offer:body.offer,wanted:body.wanted,calendar:body.calendar===true,...(body.rest_confirmed===true?{rest_confirmed:true}:{}),...(body.mail_cc===true?{mail_cc:true}:{}),...(body.draft_revision!==undefined?{draft_revision:body.draft_revision}:{})}))).digest('hex');
const outsideCode='FUORI CATALOGO';
const matchesRow=(row,offer)=>row&&row.kind===offer.kind&&row.shift_date>=offer.from&&row.shift_date<=offer.to&&(offer.kind==='vacation'||((offer.outside_catalog===true?!shiftTemplate(String(row.code).trim().toUpperCase(),row.shift_date):String(row.code).trim().toUpperCase()===offer.code)&&row.start_time===offer.start_time&&row.end_time===offer.end_time&&row.paid_minutes===offer.paid_minutes));

function activeWanted(r,offer,lockReader=locked){
 const wanted=parse(r.wanted_json);
 if(offer.kind==='work'&&!['same','rest'].includes(wanted.mode))return null;
 if(wanted.mode!=='rest')return same(normalizeWanted(wanted,offer),wanted)?wanted:null;
 // Validate the originally saved canonical dates, then drop alternatives
 // which have elapsed, changed, or are already involved in an agreement.
 if(!validDate(wanted.from)||!same(normalizeWanted(wanted,offer,addDays(wanted.from,-1)),wanted))return null;
 const dates=restDates(wanted).filter(date=>{
  if(date<=todayRome()||lockReader(r.owner_id,{kind:'rest',from:date,to:date},{kind:'rest',from:date,to:date}))return false;
  if(parse(r.source_json).length){try{restCheck(r.owner_id,date,true,false,restKindAt(wanted,date));}catch(e){if(e.swapStatus)return false;throw e;}}
  return true;
 });
 if(!dates.length)return null;
 const {rest_dates,comp_rest_dates,...other}=wanted;
 return normalizeWanted({...other,from:dates[0],to:dates.at(-1),rest_dates:dates,comp_rest_dates:(comp_rest_dates||[]).filter(d=>dates.includes(d))},offer);
}
const wantedCurrent=(r,offer)=>!!activeWanted(r,offer);
const expiredRequest=r=>{const offer=parse(r.offer_json),wanted=parse(r.wanted_json),today=todayRome();return offer.from<=today||!!wanted.to&&wanted.to<=today;};
const requestRevision=r=>reviewToken({id:r.id,offer:r.offer_json,wanted:r.wanted_json,source:r.source_json,status:r.status,event:prepare("SELECT max(id) n FROM shift_swap_events WHERE request_id=? AND event_type IN ('published','edited')").get(r.id).n});
const hasProposals=id=>!!prepare('SELECT 1 FROM shift_swap_proposals WHERE request_id=? LIMIT 1').get(id)||!!prepare('SELECT 1 FROM shift_swap_threads WHERE offer_id=? LIMIT 1').get(id);
const publicReq=(r,u)=>({id:r.id,owner:name(u),offer:parse(r.offer_json),wanted:r.status==='open'?(activeWanted(r,parse(r.offer_json))||parse(r.wanted_json)):parse(r.wanted_json),status:r.status,expired:expiredRequest(r),stale:r.status==='open'&&!expiredRequest(r)&&(!current(r.owner_id,parse(r.offer_json),parse(r.source_json))||!wantedCurrent(r,parse(r.offer_json)))});
// Calendar offers come exclusively from the authenticated user's rows. The
// preview lists projections without materialising or modifying private data.
function calendarOffer(row,today=todayRome()){
 if(!row||row.kind!=='work'||!validateShift(row))return null;
 const template=normalizeOffer({kind:'work',from:row.shift_date,code:row.code},today);
 if(!safetyInterval(row))return null;
 if(!template){
  if(row.shift_date<=today||row.shift_date>addDays(today,366)||shiftTemplate(String(row.code).trim().toUpperCase(),row.shift_date))return null;
  return {kind:'work',from:row.shift_date,to:row.shift_date,code:outsideCode,start_time:row.start_time,end_time:row.end_time,paid_minutes:row.paid_minutes,line:'',pontile:'',cavana:'',calendar_actual:true,outside_catalog:true};
 }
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
   items.push({kind:'work',from:date,to:date,code:offer?.code||outsideCode,start_time:row.start_time,end_time:row.end_time,paid_minutes:row.paid_minutes,line:offer?.line||'',eligible:!!offer&&entries.length===1,reason:entries.length!==1?'Più voci nella giornata: verifica il calendario.':!offer?'Codice non presente nel prospetto valido per questa data.':'',actual:!!offer?.calendar_actual,outside_catalog:!!offer?.outside_catalog});
  }
  // Ordinary vacation entries are never a source of company-assigned periods.
 }
 return {items,from:start,to,unavailable_catalog_dates:stats.unavailable};
}
function resolveOffer(id,body){
 if(body.offer?.kind!=='work')fail('Sono ammessi soltanto cambi turno e riposo.',400);
 if(body.calendar!==true||body.offer?.kind!=='work')return normalizeOffer(body.offer);
 if(!canCalendar(id))fail('Attiva prima il calendario personale.',403);
 if(body.offer.manual_declared===true)fail('Il turno dichiarato manualmente non può essere collegato al calendario. Selezionalo dal calendario.',400);
 const outside=body.offer.outside_catalog===true&&body.offer.code===outsideCode;
 const original=outside?null:normalizeOffer(body.offer);
 if(!original&&!outside)return null;
 const date=outside?body.offer.from:original.from;
 if(!validDate(date)||date<=todayRome()||date>addDays(todayRome(),366))return null;
 const list=projectedRows(id,date,date,rows(id,date,date));
 if(list.length!==1||list[0].kind!=='work')fail('Nel calendario non risulta un unico turno lavorativo.');
 const offer=calendarOffer(list[0]);
 if(!offer||(outside?!offer.outside_catalog:offer.outside_catalog||offer.code!==original.code))fail('Il turno del calendario non corrisponde alla selezione.');
 return offer;
}
function sourceFor(id,offer,useCalendar) {
 if(!useCalendar)return [];
 if(!canCalendar(id))fail('Attiva prima il calendario personale.',403);
 materializeRules(user(id),offer.from,offer.to);
 const found=rows(id,offer.from,offer.to);
 if(offer.kind==='vacation'){
  if(found.length!==days(offer.from,offer.to).length||found.some((r,i)=>r.kind!=='vacation'||r.shift_date!==days(offer.from,offer.to)[i]))fail('Nel calendario non risultano tutte le ferie selezionate.');
 }else if(found.length!==1||!matchesRow(found[0],offer))fail('Il turno del calendario non coincide con il prospetto o non è univoco.');
 return found.map(r=>({id:r.id,hash:hash(r)}));
}
function current(id,offer,sources,allowPast=false){
 if(offer?.kind!=='work')return false;
 const dateBasis=allowPast?addDays(offer.from,-1):todayRome();
 if(offer.calendar_actual){
  if(!sources.length||!canCalendar(id))return false;
  const row=prepare('SELECT * FROM personal_shifts WHERE user_id=? AND id=?').get(id,sources[0].id);
  if(!same(calendarOffer(row,dateBasis),offer))return false;
 }else if(!same(normalizeOffer(offer,dateBasis),offer))return false;
 if(!sources.length)return true;
 if(!canCalendar(id))return false;
 // New entries in the same day/period also invalidate the original offer.
 const actual=projectedRows(id,offer.from,offer.to,rows(id,offer.from,offer.to));
 return actual.length===sources.length&&sources.every(source=>actual.some(row=>row.id===source.id&&hash(row)===source.hash))&&actual.every(row=>matchesRow(row,offer));
}
// Manual declarations retain the previous ordinary-rest semantics. A
// compensatory rest must be confirmed by an unambiguous linked calendar.
function restCheck(id,date,linked,declared,expected=null){
 let kind='rest';
 if(linked){
  if(!canCalendar(id))fail('Consenso calendario non attivo.',403);
  const list=projectedRows(id,date,date,rows(id,date,date));
  if(list.length!==1||!isRestKind(list[0].kind))fail('Nella data indicata deve risultare un unico riposo ordinario o compensativo, non un turno o un’assenza.');
  kind=list[0].kind;
 }else if(!declared)fail('Conferma esplicitamente il riposo ordinario nella seconda giornata.',400);
 if(expected&&expected!==kind)fail('Il tipo di riposo è cambiato: controlla di nuovo il cambio.');
 return kind;
}
function validateNewWanted(id,offer,wanted,body){
 if(offer.kind!=='work')return;
 if(!['same','rest'].includes(wanted.mode))fail('Scegli cambio turno nella stessa giornata o cambio riposo.',400);
 if(wanted.mode==='rest'){
  const compensatory=[];
  for(const date of restDates(wanted)){
   if(restCheck(id,date,body.calendar===true,body.rest_confirmed===true)==='comp_rest')compensatory.push(date);
   lockCheck(id,{kind:'rest',from:date,to:date},{kind:'rest',from:date,to:date});
  }
  if(wanted.comp_rest_dates&&!same(wanted.comp_rest_dates,compensatory))fail('Il tipo di riposo è cambiato: verifica le date.');
  if(compensatory.length)wanted.comp_rest_dates=compensatory;
 }
}
function validateRestProposal(id,r,offer,original,body){
 if(offer.kind!=='work'||offer.from===original.from)return null;
 const w=parse(r.wanted_json);
 if(w.mode!=='rest')fail('Richiesta precedente: ripubblicala come cambio riposo.',409);
 return {owner:restCheck(r.owner_id,offer.from,parse(r.source_json).length>0,true,restKindAt(w,offer.from)),proposer:restCheck(id,original.from,body.calendar===true,body.rest_confirmed===true)};
}
function proposalRestTerms(r,p){
 const off=parse(r.offer_json),inc=parse(p.offer_json);
 if(off.kind!=='work'||inc.kind!=='work'||off.from===inc.from)return null;
 const terms=prepare('SELECT owner_kind,proposer_kind FROM shift_swap_rest_terms WHERE proposal_id=?').get(p.id);
 // Pre-upgrade proposals permitted only ordinary rests.
 return {owner:terms?.owner_kind||'rest',proposer:terms?.proposer_kind||'rest'};
}
function saveRestTerms(key,terms){
 if(terms)prepare('INSERT INTO shift_swap_rest_terms(proposal_id,owner_kind,proposer_kind) VALUES(?,?,?)').run(key,terms.owner,terms.proposer);
}
function checkRestTerms(r,p,terms=proposalRestTerms(r,p)){
 if(!terms)return;
 const off=parse(r.offer_json),inc=parse(p.offer_json);
 if(parse(r.wanted_json).mode!=='rest')fail('Accordo precedente: ripubblica come cambio riposo.');
 restCheck(r.owner_id,inc.from,parse(r.source_json).length>0,true,terms.owner);
 restCheck(p.proposer_id,off.from,parse(p.source_json).length>0,true,terms.proposer);
}
function ownTerms(terms,owner){return terms?{own:owner?terms.owner:terms.proposer,other:owner?terms.proposer:terms.owner}:null;}
function pair(r,p,allowPast=false){
 const a=enabled(r.owner_id),b=enabled(p.proposer_id),off= parse(r.offer_json),inc=parse(p.offer_json);
 if(!compatibleProfiles(a,b)||(!allowPast&&!wantedCurrent(r,off))||!current(a.id,off,parse(r.source_json),allowPast)||!current(b.id,inc,parse(p.source_json),allowPast)||!wantedMatches(off,allowPast?parse(r.wanted_json):activeWanted(r,off),inc))fail('Richiesta non più compatibile, scaduta o modificata.');
 if(!allowPast&&directMarker(r.id)){const d=directMarker(r.id);if(!sharedCurrent(shared(d.target_share))||d.target_rest_share&&!sharedCurrent(shared(d.target_rest_share)))fail('Le giornate condivise dal collega non sono più disponibili.');}
 if(!allowPast)checkRestTerms(r,p);
 return {a,b,off,inc};
}
function activeLocks(id,except) {
 return prepare("SELECT p.id,p.offer_json AS incoming,r.offer_json AS outgoing,r.owner_id FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id WHERE p.status IN ('agreed','approved') AND json_extract(r.offer_json,'$.kind')='work' AND json_extract(p.offer_json,'$.kind')='work' AND (r.owner_id=? OR p.proposer_id=?) AND p.id<>?").all(id,id,except||'');
}
const intersects=(a,b)=>{
 if(a.from<=b.to&&b.from<=a.to)return true;
 const asInterval=o=>o.kind==='work'?safetyInterval(workRow(o)):[romeInstants(o.from,'00:00')[0],romeInstants(addDays(o.to,1),'00:00')[0]];
 const x=asInterval(a),y=asInterval(b);
 if(!x||!y||x.some(v=>!Number.isFinite(v))||y.some(v=>!Number.isFinite(v))){
  // Old records with an impossible local clock reading remain conservative.
  const wall=o=>o.kind==='work'?interval(workRow(o)):[Date.parse(o.from+'T00:00:00Z')/60000,Date.parse(addDays(o.to,1)+'T00:00:00Z')/60000];
  const aWall=wall(a),bWall=wall(b);return !!aWall&&!!bWall&&aWall[0]<bWall[1]&&bWall[0]<aWall[1];
 }
 return x[0]<y[1]&&y[0]<x[1];
};
const lockOffers=locks=>locks.flatMap(l=>[parse(l.incoming),parse(l.outgoing)]);
const overlapsLock=(offers,off,inc)=>offers.some(o=>intersects(o,off)||intersects(o,inc));
const locked=(id,off,inc,except)=>overlapsLock(lockOffers(activeLocks(id,except)),off,inc)||bundleEngine.locked(id,off,inc,except);

function lockCheck(id,off,inc,except){
 if(locked(id,off,inc,except))fail('Una delle date è già coinvolta in un accordo.');
}
function projectedRows(id,from,to,stored,stats=null){
 const out=[...stored];
 const rules=prepare('SELECT * FROM shift_recurrence_rules WHERE user_id=? AND start_date<=? AND (until_date IS NULL OR until_date>=?)').all(id,to,from);
 if(!rules.length)return out;
 const dates=days(from,to),storedKeys=new Set(stored.filter(r=>r.series_id).map(r=>r.series_id+'|'+r.shift_date));
 const exceptions=prepare('SELECT shift_date FROM shift_recurrence_exceptions WHERE series_id=? AND shift_date BETWEEN ? AND ?');
 for(const rule of rules){
  const template=parse(rule.template_json),excepted=new Set(exceptions.all(rule.series_id,from,to).map(r=>r.shift_date));
  for(const date of dates){
   if(date<rule.start_date||rule.until_date&&date>rule.until_date)continue;
   const delta=(Date.parse(date+'T12:00:00Z')-Date.parse(rule.start_date+'T12:00:00Z'))/86400000;
   if(delta%rule.interval_days||storedKeys.has(rule.series_id+'|'+date)||excepted.has(date))continue;
   let row={...template,shift_date:date,series_id:rule.series_id,id:'projected:'+rule.series_id+':'+date};
   if(rule.follow_catalog&&row.kind==='work'){
    const t=shiftTemplate(row.code,date);if(!t){if(stats)stats.unavailable++;continue;}
    row={...row,start_time:t.inizio,end_time:t.fine,paid_minutes:minutes(t.ore_retribuite)};
   }
   if(validateShift(row)){if(row.kind==='work'&&row.extras_json){const flags=parse(row.extras_json);row=automaticExtras(row,user(id),flags,flags.__auto===1);}out.push(row);}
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
 const r=req(p.request_id),d=r&&directMarker(r.id);
 if(d&&(!sharedCurrent(shared(d.target_share))||d.target_rest_share&&!sharedCurrent(shared(d.target_rest_share))))return false;
 if(r){try{checkRestTerms(r,p);}catch(e){if(e.swapStatus)return false;throw e;}}
 return !!r&&r.status==='open'&&!expiredRequest(r)&&compatibleProfiles(enabled(r.owner_id),enabled(p.proposer_id))&&!locked(r.owner_id,parse(r.offer_json),parse(p.offer_json),p.id)&&!locked(p.proposer_id,parse(p.offer_json),parse(r.offer_json),p.id)&&wantedMatches(parse(r.offer_json),activeWanted(r,parse(r.offer_json)),parse(p.offer_json))&&current(r.owner_id,parse(r.offer_json),parse(r.source_json))&&current(p.proposer_id,parse(p.offer_json),parse(p.source_json));
}
function validKey(id){if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))fail('Identificativo operazione non valido.',400);return id;}
export function setPrefs(id,body){
 if(typeof body.matching!=='boolean'||typeof body.calendar_check!=='boolean'||(body.calendar_check&&(!body.matching||!canCalendar(id))))fail('Preferenze non valide.',400);
 prepare('INSERT INTO shift_swap_preferences(user_id,matching,calendar_check) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET matching=excluded.matching,calendar_check=excluded.calendar_check').run(id,+body.matching,+body.calendar_check);
 return prefs(id);
}
const draftRow=id=>prepare('SELECT revision,payload_json,calendar_linked,updated_at FROM shift_swap_drafts WHERE user_id=?').get(id);
const draftSummary=r=>r?{revision:r.revision,updated_at:r.updated_at}:null;
const accountDraftSummary=(id,r=draftRow(id))=>r?{...draftSummary(r),...(parse(r.payload_json).offer?.kind!=='work'||r.calendar_linked&&!canCalendar(id)?{unavailable:true}:{})}:null;
function checkDraftRevision(id,revision){
 if(revision!==null)validKey(revision);
 const current=draftRow(id);
 if((current?.revision||null)!==revision)fail('La bozza è cambiata in un’altra sessione. Aggiorna prima di continuare.');
 return current;
}
export function getDraft(id){
 if(!enabled(id))fail('Accesso non disponibile.',403);
 const r=draftRow(id),summary=accountDraftSummary(id,r);
 return {draft:summary&&!summary.unavailable?{...summary,payload:parse(r.payload_json)}:summary};
}
export function saveDraft(id,body){
 if(!enabled(id))fail('Accesso non disponibile.',403);
 return db.transaction(()=>{
  checkDraftRevision(id,body.revision);
  if(!body.payload||typeof body.payload!=='object'||Array.isArray(body.payload))fail('Bozza non valida.',400);
  const p=body.payload,preview=previewRequest(id,p);
  // Only the canonical request content; never raw form data, colleague data or review tokens.
  const payload={offer:preview.offer,wanted:preview.wanted,calendar:p.calendar===true,rest_confirmed:p.rest_confirmed===true};
  const revision=randomUUID();
  prepare('INSERT INTO shift_swap_drafts(user_id,revision,payload_json,calendar_linked) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET revision=excluded.revision,payload_json=excluded.payload_json,calendar_linked=excluded.calendar_linked,updated_at=CURRENT_TIMESTAMP').run(id,revision,JSON.stringify(payload),+payload.calendar);
  return {draft:draftSummary(draftRow(id))};
 })();
}
export function discardDraft(id,body){
 if(!enabled(id))fail('Accesso non disponibile.',403);
 return db.transaction(()=>{
  checkDraftRevision(id,body.revision);
  prepare('DELETE FROM shift_swap_drafts WHERE user_id=?').run(id);
  return {draft:null};
 })();
}
export function accountTheme(id){return prepare('SELECT theme FROM shift_swap_appearance WHERE user_id=?').get(id)?.theme||null;}
export function setAccountTheme(id,body){
 if(!['light','dark'].includes(body.theme))fail('Tema non valido.',400);
 prepare('INSERT INTO shift_swap_appearance(user_id,theme) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme').run(id,body.theme);
 return {theme:accountTheme(id)};
}
export function createRequest(id,body){
 return db.transaction(()=>{
  const key=validKey(body.id),prior=req(key),fingerprint=inputHash(body);
  if(editOperation(key)||prop(key))fail('Identificativo già utilizzato.');
  if(prior){if(!workRequest(prior)||directMarker(key)||prior.owner_id!==id||prior.input_hash!==fingerprint)fail('Identificativo già utilizzato per un’altra operazione.');return {id:key};}
  if(body.draft_revision!==undefined){if(body.draft_revision===null)fail('Riferimento bozza non valido.',400);checkDraftRevision(id,body.draft_revision);}
  const offer=resolveOffer(id,body),wanted=normalizeWanted(body.wanted,offer);
  if(!offer||!wanted)fail('Controlla date, turno e preferenze.',400);
 validateNewWanted(id,offer,wanted,body);
  checkReview(body,reviewToken({offer,wanted}));
  const source=sourceFor(id,offer,body.calendar===true);
  lockCheck(id,offer,offer);
  const ownActive=prepare("SELECT * FROM shift_swap_requests WHERE owner_id=? AND status='open'").all(id).filter(x=>!expiredRequest(x)&&wantedCurrent(x,parse(x.offer_json))&&current(id,parse(x.offer_json),parse(x.source_json)));
  if(ownActive.length>=30)fail('Limite di richieste aperte raggiunto.');
  if(ownActive.some(x=>intersects(parse(x.offer_json),offer)))fail('Esiste già una richiesta per questo periodo.');
  prepare("INSERT INTO shift_swap_requests(id,owner_id,offer_json,wanted_json,source_json,input_hash,status) VALUES(?,?,?,?,?,?,'open')").run(key,id,JSON.stringify(offer),JSON.stringify(wanted),JSON.stringify(source),fingerprint);
  event(key,null,id,'published');
  if(body.draft_revision!==undefined)prepare('DELETE FROM shift_swap_drafts WHERE user_id=? AND revision=?').run(id,body.draft_revision);
  return {id:key};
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
 const roster=[];
 if(offer.kind==='work'){
  for(const second of wanted.mode==='rest'?restDates(wanted):[null]){
   for(const entry of listRoster(id,offer.from,second).items){
    const selected=entry.second||entry.first;
    if(selected.offer.kind!=='work'||second&&!isRestKind(entry.first.offer.kind)||!wantedMatches(offer,wanted,selected.offer))continue;
    try{directPlan(id,{...body,target_share:selected.id,target_rest_share:second?entry.first.id:undefined});roster.push(entry);}catch(e){if(!e.swapStatus)throw e;}
    if(roster.length>=100)break;
   }
   if(roster.length>=100)break;
  }
 }
 return {items:list,roster};
}
const canEditOffer=id=>authorization.decide(id,'swaps.edit_offer').effective;
function requireEditOffer(id){if(!canEditOffer(id))fail('Modifica dell’offerta non autorizzata.',403);}
function editableRequest(id,rid){
 const r=req(rid);
 if(!workRequest(r)||r.owner_id!==id||directMarker(rid)||!enabled(id))fail('Richiesta non trovata.',404);
 requireEditOffer(id);
 if(r.status!=='open'||expiredRequest(r))fail('La richiesta non è più modificabile.');
 if(hasProposals(rid))fail('La richiesta ha già ricevuto proposte. Per preservare lo storico, annullala e pubblicane una nuova.');
 return r;
}
export function editRequestState(id,rid){
 const r=editableRequest(id,rid);
 return {id:r.id,offer:parse(r.offer_json),wanted:parse(r.wanted_json),calendar:parse(r.source_json).length>0,revision:requestRevision(r)};
}
function editPlan(id,rid,body){
 const r=editableRequest(id,rid);
 if(body.revision!==requestRevision(r))fail('La richiesta è cambiata. Riapri la modifica.');
 const offer=resolveOffer(id,body),wanted=normalizeWanted(body.wanted,offer);
 if(!offer||!wanted)fail('Controlla date, turno e preferenze.',400);
 validateNewWanted(id,offer,wanted,body);validatePreviewSource(id,body,offer);lockCheck(id,offer,offer);
 if(prepare("SELECT * FROM shift_swap_requests WHERE owner_id=? AND status='open' AND id<>?").all(id,rid).some(x=>!expiredRequest(x)&&wantedCurrent(x,parse(x.offer_json))&&current(id,parse(x.offer_json),parse(x.source_json))&&intersects(parse(x.offer_json),offer)))fail('Esiste già una richiesta per questo periodo.');
 return {r,offer,wanted,token:reviewToken({revision:body.revision,offer,wanted,calendar:body.calendar===true})};
}
export function previewEdit(id,rid,body){
 const p=editPlan(id,rid,body);
 return {offer:p.offer,wanted:p.wanted,offered:estimate(p.offer,enabled(id).professional_role),review_token:p.token};
}
export function editRequest(id,rid,body){
 return db.transaction(()=>{
  requireEditOffer(id);
  const key=validKey(body.id),fingerprint=reviewToken({request:rid,revision:body.revision,input:inputHash(body),token:body.review_token});
  const prior=editOperation(key);
  if(prior){if(prior.request_id!==rid||req(rid)?.owner_id!==id||prior.input_hash!==fingerprint)fail('Identificativo già utilizzato.');return {id:key,request_id:rid};}
  if(req(key)||prop(key))fail('Identificativo già utilizzato.');
  const p=editPlan(id,rid,body);
  if(body.review_token!==p.token)fail('Riapri il riepilogo prima di confermare.');
  const source=sourceFor(id,p.offer,body.calendar===true);
  prepare('UPDATE shift_swap_requests SET offer_json=?,wanted_json=?,source_json=? WHERE id=?').run(JSON.stringify(p.offer),JSON.stringify(p.wanted),JSON.stringify(source),rid);
  prepare('INSERT INTO shift_swap_edits(id,request_id,input_hash) VALUES(?,?,?)').run(key,rid,fingerprint);
  event(rid,null,id,'edited');return {id:key,request_id:rid};
 })();
}
export function previewRequest(id,body){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 if(body.draft_revision!==undefined){if(body.draft_revision===null)fail('Riferimento bozza non valido.',400);checkDraftRevision(id,body.draft_revision);}
 const offer=resolveOffer(id,body),wanted=normalizeWanted(body.wanted,offer);
 if(!offer||!wanted)fail('Controlla date, turno e preferenze.',400);
 validateNewWanted(id,offer,wanted,body);
 validatePreviewSource(id,body,offer);
 lockCheck(id,offer,offer);
 return {offer,wanted,offered:estimate(offer,me.professional_role),review_token:reviewToken({offer,wanted})};
}
export function previewProposal(id,rid,body){
 const r=req(rid),me=enabled(id);
 if(!r||directMarker(r.id)||r.owner_id===id||r.status!=='open'||!compatibleProfiles(me,enabled(r.owner_id)))fail('Richiesta non disponibile.',404);
 const offer=resolveOffer(id,body),original=parse(r.offer_json);
 if(!offer||!wantedMatches(original,activeWanted(r,original),offer)||!current(r.owner_id,original,parse(r.source_json)))fail('Proposta non compatibile.',400);
 const terms=validateRestProposal(id,r,offer,original,body);
 validatePreviewSource(id,body,offer);
 lockCheck(id,offer,original);lockCheck(r.owner_id,original,offer);
 if(screen(id,offer,original,[]).status!=='unknown')fail('Possibile conflitto o riposo insufficiente nel tuo calendario.');
 return {offer,...exchangeComparison(offer,original,me.professional_role,ownTerms(terms,false)),review_token:reviewToken({offer,original,rid,revision:requestRevision(r),terms})};
}
export function propose(id,rid,body){
 return db.transaction(()=>{
  const key=validKey(body.id),prior=prop(key),fingerprint=inputHash(body);
  if(editOperation(key)||req(key))fail('Identificativo già utilizzato.');
  if(prior){if(parse(prior.offer_json).kind!=='work'||!workRequest(req(rid))||prior.proposer_id!==id||prior.request_id!==rid||prior.input_hash!==fingerprint)fail('Identificativo già utilizzato per un’altra operazione.');return {id:key};}
  const r=req(rid);
  if(!r||directMarker(r.id)||r.owner_id===id||r.status!=='open'||!compatibleProfiles(enabled(id),enabled(r.owner_id)))fail('Richiesta non disponibile.',404);
  const offer=resolveOffer(id,body),original=parse(r.offer_json);
  if(!offer||!wantedMatches(original,activeWanted(r,original),offer)||!current(r.owner_id,original,parse(r.source_json)))fail('Proposta non compatibile.',400);
 const terms=validateRestProposal(id,r,offer,original,body);
  checkReview(body,reviewToken({offer,original,rid,revision:requestRevision(r),terms}));
  const source=sourceFor(id,offer,body.calendar===true);
  if(screen(id,offer,original,source).status!=='unknown')fail('Possibile conflitto o riposo insufficiente nel tuo calendario.');
  lockCheck(id,offer,original);lockCheck(r.owner_id,original,offer);
  const previous=prepare("SELECT * FROM shift_swap_proposals WHERE request_id=? AND proposer_id=? AND status='pending'").all(rid,id);
  if(previous.some(livePending))fail('Hai già inviato una proposta.');
  // A stale proposal can be replaced without silently deleting its history.
  for(const old of previous){prepare("UPDATE shift_swap_proposals SET status='withdrawn' WHERE id=?").run(old.id);event(rid,old.id,id,'superseded');}
  if(prepare("SELECT * FROM shift_swap_proposals WHERE proposer_id=? AND status='pending'").all(id).filter(livePending).length>=30)fail('Limite di proposte raggiunto.');
  prepare("INSERT INTO shift_swap_proposals(id,request_id,proposer_id,offer_json,source_json,input_hash,status) VALUES(?,?,?,?,?,?,'pending')").run(key,rid,id,JSON.stringify(offer),JSON.stringify(source),fingerprint);
  saveRestTerms(key,terms);event(rid,key,id,'proposed');if(body.mail_cc===true)event(rid,key,id,'mail_cc_allow');return {id:key};
 })();
}
export function cancelRequest(id,rid){
 return db.transaction(()=>{
  const r=req(rid);if(!workRequest(r)||r.owner_id!==id)fail('Richiesta non trovata.',404);
  if(r.status==='cancelled')return {ok:true};
  if(r.status!=='open')fail('Non puoi annullare una richiesta già concordata.');
  prepare("UPDATE shift_swap_requests SET status='cancelled' WHERE id=?").run(rid);
  prepare("UPDATE shift_swap_proposals SET status='withdrawn' WHERE request_id=? AND status='pending'").run(rid);
  const pendingBundles=prepare("SELECT id,revision FROM shift_swap_threads WHERE offer_id=? AND status='pending'").all(rid);
  prepare("UPDATE shift_swap_threads SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE offer_id=? AND status='pending'").run(rid);
  for(const t of pendingBundles)prepare('INSERT INTO shift_swap_thread_events(thread_id,revision,actor_id,event_type) VALUES(?,?,?,?)').run(t.id,t.revision,id,'cancel');
  event(rid,null,id,'cancelled');return {ok:true};
 })();
}
// Separate, revocable per-agreement permission; never expose addresses in board/roster.
function mailState(r,p){
 // Preserve the sender of agreements accepted with the previous workflow.
 const modern=p.status==='pending'||!!prepare("SELECT 1 FROM shift_swap_events WHERE proposal_id=? AND event_type='mail_workflow_v2' LIMIT 1").get(p.id);
 const sender_is_owner=modern&&!directMarker(r.id);
 const sender=sender_is_owner?r.owner_id:p.proposer_id,recipient=sender_is_owner?p.proposer_id:r.owner_id;
 const latest=prepare("SELECT event_type FROM shift_swap_events WHERE proposal_id=? AND actor_id=? AND event_type IN ('mail_cc_allow','mail_cc_revoke') ORDER BY id DESC LIMIT 1").get(p.id,recipient);
 const sent=!!prepare("SELECT 1 FROM shift_swap_events WHERE proposal_id=? AND actor_id=? AND event_type='mail_sent_declared' LIMIT 1").get(p.id,sender);
 return {cc_allowed:latest?.event_type==='mail_cc_allow',sent_declared:sent,sender_is_owner,modern};
}
function mailAgreement(id,pid){
 const p=prop(pid),r=p&&req(p.request_id);
 if(!workRequest(r)||parse(p.offer_json).kind!=='work'||![r.owner_id,p.proposer_id].includes(id)||!compatibleProfiles(enabled(r.owner_id),enabled(p.proposer_id)))fail('Accordo non disponibile.',404);
 if(p.status!=='agreed'||expiredRequest(r)||parse(p.offer_json).from<=todayRome())fail('La richiesta email è disponibile solo per accordi futuri in attesa di autorizzazione.');
 return {p,r};
}
export function swapMailChoice(id,pid,body){
 return db.transaction(()=>{
  const {p,r}=mailAgreement(id,pid),state=mailState(r,p);
  if(id!==(state.sender_is_owner?p.proposer_id:r.owner_id))fail('Solo il collega in copia può autorizzare il proprio indirizzo.',403);
  if(state.sent_declared)fail('Invio già registrato.');
  if(typeof body.allow!=='boolean')fail('Scelta non valida.',400);
  if(state.cc_allowed!==body.allow)event(r.id,p.id,id,body.allow?'mail_cc_allow':'mail_cc_revoke');
  return mailState(r,p);
 })();
}
export function swapMailSent(id,pid){
 return db.transaction(()=>{
  const {p,r}=mailAgreement(id,pid);
  const state=mailState(r,p);if(id!==(state.sender_is_owner?r.owner_id:p.proposer_id))fail('L’invio spetta al collega incaricato.',403);
  if(!state.sent_declared)event(r.id,p.id,id,'mail_sent_declared');
  return mailState(r,p);
 })();
}
export function swapMailDraft(id,pid){
 const {p,r}=mailAgreement(id,pid);
 const state=mailState(r,p);if(id!==(state.sender_is_owner?r.owner_id:p.proposer_id))fail('L’invio spetta al collega incaricato.',403);
 if(!state.cc_allowed)fail('Il collega non ha autorizzato l’indirizzo in copia.');
 if(state.sent_declared)fail('L’invio risulta già dichiarato.');
 const cc=prepare('SELECT email FROM users WHERE id=?').get(state.sender_is_owner?p.proposer_id:r.owner_id)?.email;
 if(typeof cc!=='string'||cc.length>254||!/^[^\s@,;<>?&#%]+@[^\s@,;<>?&#%]+\.[^\s@,;<>?&#%]+$/.test(cc))fail('Indirizzo del collega non valido. Usa il riepilogo da copiare.');
 const a=enabled(r.owner_id),b=enabled(p.proposer_id),off=parse(r.offer_json),inc=parse(p.offer_json),terms=proposalRestTerms(r,p);
 const person=u=>u.nome+' '+u.cognome,date=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
 const shift=o=>o.code+' ('+o.start_time+'–'+o.end_time+(o.end_time<=o.start_time?' del giorno successivo':'')+')';
 const rest=k=>k==='comp_rest'?'Riposo compensativo':'Riposo ordinario';
 const lines=terms?[date(off.from)+': '+person(a)+' da '+shift(off)+' a '+rest(terms.owner)+'; '+person(b)+' da '+rest(terms.proposer)+' a '+shift(off)+'.',date(inc.from)+': '+person(a)+' da '+rest(terms.owner)+' a '+shift(inc)+'; '+person(b)+' da '+shift(inc)+' a '+rest(terms.proposer)+'.']:[date(off.from)+': '+person(a)+' da '+shift(off)+' a '+shift(inc)+'.',date(off.from)+': '+person(b)+' da '+shift(inc)+' a '+shift(off)+'.'];
 return {to:'cambioturno@alilaguna.it',cc,subject:'Richiesta '+(terms?'cambio riposo':'cambio turno')+' – '+[...new Set([off.from,inc.from])].sort().map(date).join(' e '),body:['Buongiorno,','','chiediamo l’autorizzazione al seguente cambio, concordato tra entrambi i colleghi:','',...lines,'','Restiamo in attesa di conferma.','Grazie e cordiali saluti.','',person(state.sender_is_owner?a:b)].join('\r\n')};
}
export function proposalAction(id,pid,action,options={}){
 return db.transaction(()=>{
  const p=prop(pid),r=p&&req(p.request_id);
  if(!workRequest(r)||parse(p.offer_json).kind!=='work'||![r.owner_id,p.proposer_id].includes(id))fail('Proposta non trovata.',404);
  const owner=r.owner_id===id;
  if(action==='accept'){
   if(!owner)fail('Solo il destinatario può accettare.',403);
   if(['agreed','approved','refused'].includes(p.status))return {ok:true};
   if(p.status!=='pending'||r.status!=='open')fail('Proposta non più disponibile.');
   const {a,b,off,inc}=pair(r,p);
   lockCheck(a.id,off,inc,pid);lockCheck(b.id,inc,off,pid);
   if([screen(a.id,off,inc,parse(r.source_json)),screen(b.id,inc,off,parse(p.source_json))].some(x=>x.status!=='unknown'))fail('Possibile sovrapposizione o riposo insufficiente: verifica il calendario prima di riprovare.');
   event(r.id,pid,id,'mail_workflow_v2');
   prepare("UPDATE shift_swap_proposals SET status='agreed' WHERE id=?").run(pid);
   prepare("UPDATE shift_swap_requests SET status='agreed' WHERE id=?").run(r.id);
   const competing=prepare("SELECT id FROM shift_swap_proposals WHERE request_id=? AND id<>? AND status='pending'").all(r.id,pid);
   prepare("UPDATE shift_swap_proposals SET status='rejected' WHERE request_id=? AND id<>? AND status='pending'").run(r.id,pid);
   for(const declined of competing)event(r.id,declined.id,id,'reject');
  }else if(action==='reject'||action==='withdraw'){
   const status=action==='reject'?'rejected':'withdrawn';
   if((action==='reject')!==owner)fail('Operazione non autorizzata.',403);
   if(p.status===status)return {ok:true};
   if(p.status!=='pending')fail('La proposta non è più in attesa.');
   prepare('UPDATE shift_swap_proposals SET status=? WHERE id=?').run(status,pid);
  }else if(action==='cancel_agreement'){
   if(p.status==='withdrawn'&&r.status==='cancelled')return {ok:true};
   if(p.status!=='agreed'||p.owner_outcome||p.proposer_outcome||mailState(r,p).sent_declared)fail('Non puoi ritirare un accordo dopo l’invio registrato o un esito aziendale.');
   prepare("UPDATE shift_swap_proposals SET status='withdrawn' WHERE id=?").run(pid);
   prepare("UPDATE shift_swap_requests SET status='cancelled' WHERE id=?").run(r.id);
  }else if(action==='company_yes'||action==='company_no'){
   if(mailState(r,p).modern)fail('Registra soltanto l’invio della mail per questo cambio.');
   const value=action==='company_yes'?'yes':'no',field=owner?'owner_outcome':'proposer_outcome';
   if(p[field]===value)return {ok:true};
   if(p.status!=='agreed'||p[field])fail('Esito già registrato o accordo non disponibile.');
   // Record the declared real-world outcome even if the personal calendar
   // has meanwhile been edited. Calendar application remains independently checked.
   if(value==='yes'&&!compatibleProfiles(enabled(r.owner_id),enabled(p.proposer_id)))fail('I partecipanti devono essere ancora abilitati e appartenere alla stessa qualifica.');
   if(value==='yes'&&parse(r.offer_json).kind==='vacation'&&!wantedMatches(parse(r.offer_json),parse(r.wanted_json),parse(p.offer_json)))fail('Accordo ferie precedente o periodo non più valido: verifica con l’ufficio, non registrare un nuovo esito nella BETA.');
   prepare('UPDATE shift_swap_proposals SET '+field+'=? WHERE id=?').run(value,pid);
   const latest=prop(pid);
   if(value==='no'||(latest.owner_outcome==='yes'&&latest.proposer_outcome==='yes')){
    prepare('UPDATE shift_swap_proposals SET status=? WHERE id=?').run(value==='no'?'refused':'approved',pid);
    prepare("UPDATE shift_swap_requests SET status='closed' WHERE id=?").run(r.id);
   }
  }else fail('Azione non valida.',400);
  event(r.id,pid,id,action);if(action==='accept'&&options.mail_cc===true&&directMarker(r.id))event(r.id,pid,id,'mail_cc_allow');return {ok:true};
 })();
}
function calendarPlan(id,pid,options={}){
 const p=prop(pid),r=p&&req(p.request_id);
 if(!workRequest(r)||parse(p.offer_json).kind!=='work'||![r.owner_id,p.proposer_id].includes(id))fail('Proposta non trovata.',404);
 const own=r.owner_id===id,field=own?'owner_applied':'proposer_applied';
 if(p[field])return {already:true,p,r,field};
 if(!compatibleProfiles(enabled(r.owner_id),enabled(p.proposer_id))||!canCalendar(id)||!(p.status==='approved'||p.status==='agreed'&&mailState(r,p).sent_declared))fail('Serve la dichiarazione di invio della mail e il consenso Calendario.');
 const original=parse(own?r.offer_json:p.offer_json),incoming=parse(own?p.offer_json:r.offer_json);
 if(original.kind!=='work'||incoming.kind!=='work')fail('Ferie programmate: verifica il nuovo prospetto e aggiorna manualmente le singole giornate.');
 if(original.from<=todayRome()||incoming.from<=todayRome())fail('Date già iniziate: aggiorna manualmente il calendario.');
 if(!validateShift(workRow(incoming))||!safetyInterval(workRow(incoming)))fail('Orari ricevuti non validi: verifica il prospetto autorizzato.');
 if(!incoming.outside_catalog&&!incoming.calendar_actual&&!same(normalizeOffer(incoming),incoming))fail('Prospetto modificato: aggiorna manualmente dopo verifica.');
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
  const terms=ownTerms(proposalRestTerms(r,p),own);
  if(destination.length!==1||!terms||destination[0].kind!==terms.own)fail('Il tipo di riposo nella data di destinazione non corrisponde a quello concordato. Aggiorna manualmente dopo verifica.');
  target=destination[0];
 }
 const changes=target.id===row.id?[{row,kind:'work',incoming}]:[{row,kind:target.kind},{row:target,kind:'work',incoming}];
 // Individual choices are never included in an offer, a shared roster or a
 // counterparty response. Reuse exactly the calendar's validation and flags.
 const supplied=extrasOf(options);
 if(!supplied)fail('Indennità non valide.',400);
 if(options.extras_auto===false&&options.extras==null)fail('Seleziona le indennità manuali.',400);
 const automatic=options.extras_auto!==false;
 const nextWork=automaticExtras({...workRow(incoming),extras_json:JSON.stringify(supplied)},user(id),supplied,automatic);
 const cleared=JSON.stringify(Object.fromEntries([...allowanceIds].map(k=>[k,0])));
 for(const change of changes){
  change.next=change.kind==='work'?{...change.row,...nextWork,note:change.row.note,series_id:null,break_start:null,break_end:null}:{...change.row,kind:change.kind,code:change.kind==='comp_rest'?'Riposo compensativo':'Riposo',start_time:'00:00',end_time:'00:00',paid_minutes:0,extras_json:cleared,series_id:null,break_start:null,break_end:null};
  change.next.color=preferredShiftColor(id,change.next);
 }
 const monthTotals=[];
 for(const month of [...new Set(changes.map(c=>c.row.shift_date.slice(0,7)))].sort()){
  const first=month+'-01',last=addDays(new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,10),-1);
  const stats={unavailable:0};
  const before=projectedRows(id,first,last,rows(id,first,last),stats);
  const after=before.map(row=>changes.find(c=>c.row.id===row.id)?.next||row);
  const current=totalsWithAllowances(before),proposed=totalsWithAllowances(after);
  monthTotals.push({month,current,proposed,delta:Object.fromEntries(Object.keys(current).map(k=>[k,proposed[k]-current[k]])),unavailable:stats.unavailable});
 }
 const extras=parse(nextWork.extras_json);delete extras.__auto;
 const actual=parse(row.extras_json||'{}');
 const comparison=exchangeComparison(original,incoming,user(id).professional_role,ownTerms(proposalRestTerms(r,p),own));
 const labels=flags=>allowanceItems.filter(x=>flags[x.id]).map(x=>x.label);
 comparison.offered={...comparison.offered,allowances:labels(actual),allowances_known:true};
 comparison.incoming={...comparison.incoming,allowances:labels(extras),allowances_known:true};
 comparison.private_calendar=true;comparison.calendar_months=monthTotals;
 comparison.allowance_items=allowanceItems;
 const token=reviewToken({pid,id,changes:changes.map(c=>[hash(c.row),c.row.extras_json,c.row.color,c.kind,c.next.code,c.next.start_time,c.next.end_time,c.next.paid_minutes,c.next.extras_json,c.next.color]),monthTotals});
 return {p,r,field,changes,token,comparison,allowances:{items:allowanceItems,extras,extras_auto:automatic}};
}
export function previewCalendar(id,pid,options={}){
 return db.transaction(()=>{
  const plan=calendarPlan(id,pid,options);
  if(plan.already)return {already:true};
  return {token:plan.token,comparison:plan.comparison,allowances:plan.allowances,changes:plan.changes.map(c=>({date:c.row.shift_date,from:c.row.code,to:c.next.code,previous_start:c.row.start_time,previous_end:c.row.end_time,start:isRestKind(c.kind)?null:c.next.start_time,end:isRestKind(c.kind)?null:c.next.end_time,paid_minutes:c.next.paid_minutes,color:c.next.color,series_exception:!!c.row.series_id}))};
 })();
}
export function applyCalendar(id,pid,token,options={}){
 const result=db.transaction(()=>{
  const plan=calendarPlan(id,pid,options);
  if(plan.already)return {ok:true};
  const {p,r,field,changes}=plan;
  if(typeof token!=='string'||token!==plan.token)fail('Il calendario è cambiato o manca l’anteprima. Riapri la verifica prima di confermare.');
  for(const c of changes){
   const row=c.row;
   if(row.series_id&&prepare('SELECT 1 FROM shift_recurrence_rules WHERE series_id=? AND user_id=?').get(row.series_id,id))prepare('INSERT OR IGNORE INTO shift_recurrence_exceptions(series_id,shift_date) VALUES(?,?)').run(row.series_id,row.shift_date);
   const next=c.next;
   prepare("UPDATE personal_shifts SET kind=?,code=?,start_time=?,end_time=?,paid_minutes=?,break_start=NULL,break_end=NULL,extras_json=?,color=?,series_id=NULL WHERE id=? AND user_id=?").run(next.kind,next.code,next.start_time,next.end_time,next.paid_minutes,next.extras_json,next.color,row.id,id);
  }
  prepare('UPDATE shift_swap_proposals SET '+field+'=1 WHERE id=?').run(pid);
  const updated=prop(pid);if(updated.owner_applied&&updated.proposer_applied)prepare("UPDATE shift_swap_requests SET status='closed' WHERE id=?").run(r.id);
  event(r.id,pid,id,'calendar_applied');return {ok:true};
 })();
 syncAutoRosterAfterCalendar(id);return result;
}
const shared=id=>typeof id==='string'?prepare('SELECT * FROM shift_swap_roster WHERE id=?').get(id):null;
const rosterEnabled=id=>!!enabled(id)&&canCalendar(id)&&rosterConsent(id).choice==='accept';
const validRosterDate=date=>validDate(date)&&date>todayRome()&&date<=addDays(todayRome(),366);
// Compensatory and ordinary rests are distinct exchangeable date categories.
function rosterOffer(row,date){
 if(row.kind==='rest')return {kind:'rest',from:date,to:date,code:'Riposo'};
 if(row.kind==='comp_rest')return {kind:'comp_rest',from:date,to:date,code:'Riposo compensativo'};
 const offer=row.kind==='work'?calendarOffer(row):null;
 return offer;
}
// A roster share is always bound to one exact ordinary calendar row.
// Bulk reading shares and calendar rows never bypasses authorization.
function sharedMatches(s,list,today,horizon=addDays(today,366)){
 if(!s||s.shift_date<=today||s.shift_date>horizon||list.length!==1)return false;
 const offer=parse(s.offer_json),sources=parse(s.source_json),row=list[0];
 if(sources.length!==1||sources[0].id!==row.id||sources[0].hash!==hash(row))return false;
 if(!['work','rest','comp_rest'].includes(row.kind)||offer.kind!==row.kind)return false;
 const actual=row.kind==='work'?calendarOffer(row,today):rosterOffer(row,s.shift_date);
 return !!actual&&same(actual,offer);
}
function sharedCurrent(s){
 if(!s||!rosterEnabled(s.user_id)||!validRosterDate(s.shift_date))return false;
 return sharedMatches(s,projectedRows(s.user_id,s.shift_date,s.shift_date,rows(s.user_id,s.shift_date,s.shift_date)),todayRome());
}
function currentSharesInRange(id,from,to,shares){
 const byDate=new Map(),today=todayRome(),horizon=addDays(today,366);
 if(!shares.length)return [];
 for(const row of projectedRows(id,from,to,rows(id,from,to))){
  if(!byDate.has(row.shift_date))byDate.set(row.shift_date,[]);
  byDate.get(row.shift_date).push(row);
 }
 return shares.filter(s=>sharedMatches(s,byDate.get(s.shift_date)||[],today,horizon));
}
const publicShare=s=>({id:s.id,date:s.shift_date,offer:parse(s.offer_json)});
// One account-wide consent is the sole publication switch. No per-day or
// fixed-interval preference can expand or narrow the current policy.
function rollingPlan(id){
 const today=todayRome(),from=addDays(today,1),to=addDays(today,366);
 const stored=rows(id,from,to),projected=projectedRows(id,from,to,stored),byDate=new Map();
 for(const row of projected){if(!byDate.has(row.shift_date))byDate.set(row.shift_date,[]);byDate.get(row.shift_date).push(row);}
 const existing=prepare('SELECT * FROM shift_swap_roster WHERE user_id=? AND shift_date>=? ORDER BY shift_date').all(id,from),previous=new Map(existing.map(s=>[s.shift_date,s]));
 const candidates=[];
 for(const [date,list] of byDate){
  if(list.length!==1)continue;
  const row=list[0],offer=rosterOffer(row,date);
  if(!offer)continue;
  candidates.push({date,row,offer,previous:previous.get(date)});
 }
 const eligible=new Set(candidates.map(c=>c.date));
 return {from,to,candidates,update:candidates.filter(c=>!c.previous||!sharedMatches(c.previous,[c.row],today,to)),remove:existing.filter(s=>!eligible.has(s.shift_date))};
}
export function rosterState(id){
 const active=rosterEnabled(id),state=rosterConsent(id),today=todayRome(),horizon=addDays(today,366);
 const shares=active?prepare('SELECT * FROM shift_swap_roster WHERE user_id=? AND shift_date>? AND shift_date<=? ORDER BY shift_date LIMIT 366').all(id,today,horizon):[];
 const valid=shares.length?new Set(currentSharesInRange(id,shares[0].shift_date,shares.at(-1).shift_date,shares).map(s=>s.id)):new Set();
 const plan=active?rollingPlan(id):null;
 return {policy:rosterPolicy,hash:rosterPolicyHash,state,calendar:canCalendar(id),active,count:valid.size,pending:plan?plan.update.length+plan.remove.length:0,mine:shares.map(s=>({...publicShare(s),current:valid.has(s.id)}))};
}
export function rosterChoice(id,body){
 if(body.choice==='accept'&&(!enabled(id)||!canCalendar(id)))fail('Attiva prima il consenso Calendario.',403);
 return db.transaction(()=>{
  if(!recordRosterConsent(id,body.choice,body.version,body.hash))fail('Scelta consenso non valida.',400);
  if(body.choice==='accept'){
   // Remove obsolete interval/exclusion configuration, not the calendar or
   // accepted agreements. Preserve unchanged share IDs for pending proposals.
   prepare('DELETE FROM shift_swap_roster_auto WHERE user_id=?').run(id);
   syncAutoRoster(id);
  }
  return rosterState(id);
 })();
}
function removeShared(s){
 prepare("DELETE FROM shift_swap_requests WHERE status='open' AND id IN (SELECT request_id FROM shift_swap_direct WHERE target_share=? OR target_rest_share=?)").run(s.id,s.id);
 prepare('DELETE FROM shift_swap_roster WHERE id=?').run(s.id);
}
export function syncAutoRoster(id){
 if(!rosterEnabled(id))return {updated:0,removed:0};
 return db.transaction(()=>{
  let plan=rollingPlan(id);
  // A projected recurring work/rest row may need its ordinary calendar
  // occurrence materialized before it can be referenced by an agreement.
  // Never do this on a roster read, or before the new consent is accepted.
  if(plan.update.some(c=>typeof c.row.id==='string'&&c.row.id.startsWith('projected:'))){
   materializeRules(user(id),plan.from,plan.to);plan=rollingPlan(id);
  }
  for(const old of plan.remove)removeShared(old);
  for(const c of plan.update){
   if(typeof c.row.id==='string'&&c.row.id.startsWith('projected:'))continue;
   if(c.previous)removeShared(c.previous);
   prepare('INSERT INTO shift_swap_roster(id,user_id,shift_date,offer_json,source_json) VALUES(?,?,?,?,?)').run(randomUUID(),id,c.date,JSON.stringify(c.offer),JSON.stringify([{id:c.row.id,hash:hash(c.row)}]));
  }
  return {updated:plan.update.filter(c=>!(typeof c.row.id==='string'&&c.row.id.startsWith('projected:'))).length,removed:plan.remove.length};
 })();
}
export function syncAutoRosterAfterCalendar(id){
 try{return syncAutoRoster(id);}catch(e){console.error('Sincronizzazione prospetto non riuscita:',e.name);return {warning:true};}
}
// Startup and periodic repair extend the rolling horizon even when an
// account is not signed in; fail closed for outdated snapshots.
export function syncAllRosters(){
 const ids=prepare("SELECT c.user_id FROM shift_swap_roster_consents c WHERE c.id=(SELECT max(x.id) FROM shift_swap_roster_consents x WHERE x.user_id=c.user_id) AND c.choice='accept' AND c.version=? AND c.policy_hash=?").all(rosterPolicy.version,rosterPolicyHash);
 let updated=0,removed=0,failed=0;
 for(const {user_id} of ids){const result=syncAutoRosterAfterCalendar(user_id);if(result.warning)failed++;else{updated+=result.updated;removed+=result.removed;}}
 return {updated,removed,failed};
}
export function listRoster(id,date,second){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 if(!validRosterDate(date)||second&&(!validRosterDate(second)||date===second))fail('Date del prospetto non valide.',400);
 const all=prepare("SELECT s.* FROM shift_swap_roster s JOIN users u ON u.id=s.user_id JOIN shift_swap_consents c ON c.id=(SELECT max(c2.id) FROM shift_swap_consents c2 WHERE c2.user_id=u.id) JOIN shift_swap_roster_consents rc ON rc.id=(SELECT max(rc2.id) FROM shift_swap_roster_consents rc2 WHERE rc2.user_id=u.id) WHERE s.shift_date=? AND s.user_id<>? AND u.active=1 AND u.verified=1 AND u.approved_at IS NOT NULL AND u.professional_role=? AND c.choice='accept' AND c.version=? AND c.policy_hash=? AND rc.choice='accept' AND rc.version=? AND rc.policy_hash=? ORDER BY u.cognome,u.nome,u.id LIMIT 500").all(date,id,me.professional_role,swapPolicy.version,swapPolicyHash,rosterPolicy.version,rosterPolicyHash);
 const items=[];
 for(const a of all){
  const colleague=enabled(a.user_id);if(!compatibleProfiles(me,colleague)||!sharedCurrent(a))continue;
  const b=second?prepare('SELECT * FROM shift_swap_roster WHERE user_id=? AND shift_date=?').get(a.user_id,second):null;
  if(second&&(!b||!sharedCurrent(b)))continue;
  items.push({owner:name(colleague),first:publicShare(a),second:b?publicShare(b):null});
 }
 return {items,date,second:second||null};
}
export function rosterPeriod(id,from,to,page=1){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 if(!validRosterDate(from)||!validRosterDate(to)||from>to||to>addDays(from,30)||!Number.isInteger(page)||page<1||page>1000)fail('Intervallo del prospetto non valido (massimo 31 giorni).',400);
 const pageSize=25;
 // Select only consenting accounts of the same qualification. Never export
 // an identifier of the account itself or the source calendar rows.
 const peers=prepare("SELECT DISTINCT u.id FROM users u JOIN shift_swap_roster s ON s.user_id=u.id JOIN shift_swap_consents c ON c.id=(SELECT max(c2.id) FROM shift_swap_consents c2 WHERE c2.user_id=u.id) JOIN shift_swap_roster_consents rc ON rc.id=(SELECT max(rc2.id) FROM shift_swap_roster_consents rc2 WHERE rc2.user_id=u.id) WHERE s.shift_date BETWEEN ? AND ? AND u.id<>? AND u.active=1 AND u.verified=1 AND u.approved_at IS NOT NULL AND u.professional_role=? AND c.choice='accept' AND c.version=? AND c.policy_hash=? AND rc.choice='accept' AND rc.version=? AND rc.policy_hash=? ORDER BY u.cognome,u.nome,u.id LIMIT 26 OFFSET ?").all(from,to,id,me.professional_role,swapPolicy.version,swapPolicyHash,rosterPolicy.version,rosterPolicyHash,(page-1)*pageSize);
 const items=[];
 for(const peer of peers.slice(0,pageSize)){
  const colleague=enabled(peer.id);
  if(!compatibleProfiles(me,colleague)||!canCalendar(peer.id)||rosterConsent(peer.id).choice!=='accept')continue;
  const shares=prepare('SELECT * FROM shift_swap_roster WHERE user_id=? AND shift_date BETWEEN ? AND ? ORDER BY shift_date').all(peer.id,from,to);
  const entries=currentSharesInRange(peer.id,from,to,shares).map(publicShare);
  if(entries.length)items.push({owner:name(colleague),entries});
 }
 return {items,from,to,page,hasNext:peers.length>pageSize};
}
// A selected colleague day is an opaque share identifier, not an account
// lookup. Return only already-consented peer days and candidate exchanges.
// This operation is read-only, including projected recurrence rows.
export function rosterOptions(id,shareId){
 const me=enabled(id),selected=shared(shareId),peer=selected&&enabled(selected.user_id);
 if(!compatibleProfiles(me,peer)||selected.user_id===id||!sharedCurrent(selected))fail('Giornata non più disponibile.',404);
 const selectedOffer=parse(selected.offer_json),owner=name(peer);
 if(!canCalendar(id))return {calendar:false,manual:selectedOffer.kind==='work',items:[],truncated:false};
 const from=addDays(todayRome(),1),to=addDays(todayRome(),366);
 const ownByDate=new Map();
 for(const row of projectedRows(id,from,to,rows(id,from,to))){
  const list=ownByDate.get(row.shift_date)||[];list.push(row);ownByDate.set(row.shift_date,list);
 }
 const unique=date=>{const list=ownByDate.get(date)||[];return list.length===1?list[0]:null;};
 const own=unique(selected.shift_date),items=[];
 const tryPair=(workShare,restShare=null)=>{
  const offer=calendarOffer(unique(restShare?.shift_date||workShare.shift_date));
  if(!offer)return;
  try{
   directPlan(id,{offer,calendar:true,target_share:workShare.id,...(restShare?{target_rest_share:restShare.id}:{})});
   items.push({owner,first:publicShare(restShare||workShare),second:restShare?publicShare(workShare):null});
  }catch(e){if(!e.swapStatus)throw e;}
 };
 if(selectedOffer.kind==='work'&&own?.kind==='work')tryPair(selected);
 else if((selectedOffer.kind==='work'&&isRestKind(own?.kind))||(isRestKind(selectedOffer.kind)&&own?.kind==='work')){
  const shares=prepare('SELECT * FROM shift_swap_roster WHERE user_id=? AND shift_date BETWEEN ? AND ? ORDER BY shift_date').all(selected.user_id,from,to);
  const candidates=currentSharesInRange(selected.user_id,from,to,shares).filter(x=>x.id!==selected.id).sort((a,b)=>Math.abs(Date.parse(a.shift_date)-Date.parse(selected.shift_date))-Math.abs(Date.parse(b.shift_date)-Date.parse(selected.shift_date))||a.shift_date.localeCompare(b.shift_date));
  for(const candidate of candidates){
   const kind=parse(candidate.offer_json).kind,row=unique(candidate.shift_date);
   if(selectedOffer.kind==='work'&&isRestKind(kind)&&row?.kind==='work')tryPair(selected,candidate);
   else if(isRestKind(selectedOffer.kind)&&kind==='work'&&isRestKind(row?.kind))tryPair(candidate,selected);
   if(items.length>=41)break;
  }
 }
 return {calendar:true,manual:selectedOffer.kind==='work'&&!ownByDate.has(selected.shift_date),items:items.slice(0,40),truncated:items.length>40};
}
function directPlan(id,body){
 const me=enabled(id),target=shared(body.target_share),colleague=target&&enabled(target.user_id);
 if(!compatibleProfiles(me,colleague)||target.user_id===id||!sharedCurrent(target))fail('Giornata non più disponibile.',404);
 const incoming=parse(target.offer_json);
 if(incoming.kind!=='work')fail('Seleziona un turno lavorativo del collega.',400);
 const offer=resolveOffer(id,body);
 if(!offer||offer.kind!=='work')fail('Scegli il tuo turno lavorativo.',400);
 const cross=offer.from!==incoming.from;
 const rest=cross?shared(body.target_rest_share):null;
 if(cross&&(!rest||rest.user_id!==target.user_id||rest.shift_date!==offer.from||!sharedCurrent(rest)||!isRestKind(parse(rest.offer_json).kind)))fail('Servono entrambe le giornate condivise del collega, compreso il suo riposo ordinario o compensativo.');
 if(!cross&&body.target_rest_share)fail('Cambio nella stessa giornata: non occorre un riposo.',400);
 const terms=cross?{owner:parse(rest.offer_json).kind,proposer:restCheck(id,incoming.from,body.calendar===true,body.rest_confirmed===true)}:null;
 const wanted=normalizeWanted({mode:cross?'rest':'same',from:offer.from,...(terms?.owner==='comp_rest'?{comp_rest_dates:[offer.from]}:{}),...(offer.outside_catalog?{}:{code:offer.code})},incoming);
 if(!wanted||!wantedMatches(incoming,wanted,offer))fail('Turni non compatibili.',400);
 lockCheck(id,offer,incoming);lockCheck(target.user_id,incoming,offer);
 if(screen(id,offer,incoming,[]).status!=='unknown'||screen(target.user_id,incoming,offer,parse(target.source_json)).status!=='unknown')fail('Possibile conflitto: verifica i turni prima di proporre il cambio.');
 // A compatible public announcement takes precedence over an independent
 // direct proposal. Compare the real shift facts, not private calendar notes.
 const matching=prepare("SELECT * FROM shift_swap_requests WHERE owner_id=? AND status='open' AND json_extract(offer_json,'$.kind')='work' AND json_extract(offer_json,'$.from')=? AND id NOT IN (SELECT request_id FROM shift_swap_direct) ORDER BY created_at,id").all(target.user_id,incoming.from).filter(r=>{
  const original=parse(r.offer_json);
  if(!['kind','from','to','code','start_time','end_time','paid_minutes'].every(k=>original[k]===incoming[k]))return false;
  try{const review=previewProposal(id,r.id,body);return same(review.rest||null,ownTerms(terms,false)||null);}catch(e){if(!e.status||e.status>=500)throw e;return false;}
 });
 if(matching.length>1)fail('Il collega ha più annunci compatibili: scegli quello desiderato nella Bacheca.');
 const linked=matching[0]?linkedRequest(id,matching[0].id):null;
 const token=reviewToken({offer,incoming,wanted,target:target.id,rest:rest?.id||null,terms,...(linked?{linked:linked.id}:{})});
 return {me,target,rest,incoming,offer,wanted,token,terms,linked};
}
export function previewDirect(id,body){
 const p=directPlan(id,body);return {offer:p.offer,incoming_offer:p.incoming,...exchangeComparison(p.offer,p.incoming,p.me.professional_role,ownTerms(p.terms,false)),review_token:p.token,...(p.linked?{linked_request:p.linked}:{})};
}
export function createDirect(id,body){
 return db.transaction(()=>{
  const key=validKey(body.id),fingerprint=reviewToken({input:inputHash(body),target:body.target_share,rest:body.target_rest_share||null});
  const existing=prop(key);
  if(existing){if(existing.proposer_id!==id||existing.input_hash!==fingerprint||!directMarker(existing.request_id))fail('Identificativo già utilizzato.');return {id:key};}
  if(req(key)||editOperation(key))fail('Identificativo già utilizzato.');
  const p=directPlan(id,body);
  if(p.linked)fail('Esiste già un annuncio compatibile: rispondi a quello dalla Bacheca.');
  if(body.review_token!==p.token)fail('Riapri il riepilogo: i dati sono cambiati.');
  if(prepare("SELECT * FROM shift_swap_proposals WHERE proposer_id=? AND status='pending'").all(id).filter(livePending).length>=30)fail('Limite proposte raggiunto.');
  if(prepare("SELECT p.* FROM shift_swap_direct d JOIN shift_swap_proposals p ON p.request_id=d.request_id WHERE p.proposer_id=? AND p.status='pending' AND d.target_share=?").all(id,p.target.id).some(livePending))fail('Hai già inviato una proposta per questo turno.');
  const source=sourceFor(id,p.offer,body.calendar===true);
  prepare("INSERT INTO shift_swap_requests(id,owner_id,offer_json,wanted_json,source_json,input_hash,status) VALUES(?,?,?,?,?,?,'open')").run(key,p.target.user_id,JSON.stringify(p.incoming),JSON.stringify(p.wanted),p.target.source_json,fingerprint);
  prepare('INSERT INTO shift_swap_direct(request_id,target_share,target_rest_share) VALUES(?,?,?)').run(key,p.target.id,p.rest?.id||null);
  prepare("INSERT INTO shift_swap_proposals(id,request_id,proposer_id,offer_json,source_json,input_hash,status) VALUES(?,?,?,?,?,?,'pending')").run(key,key,id,JSON.stringify(p.offer),JSON.stringify(source),fingerprint);
  saveRestTerms(key,p.terms);event(key,key,id,'direct_proposed');return {id:key};
 })();
}
export const operationScope=id=>createHmac('sha256',getJwtSecret()).update('shift-swaps/operation-recovery/v1/'+id).digest('hex');
const calendarPolicyHash=policyHash('calendar');
// Monotonic consent row IDs distinguish revoke/reaccept even within one second.
// Expose only an opaque account-bound stamp, never internal row identifiers.
export function accessRevision(id,qualification){
 const rows=prepare("SELECT (SELECT id FROM shift_swap_consents WHERE user_id=? ORDER BY id DESC LIMIT 1) AS bacheca, (SELECT id FROM shift_swap_roster_consents WHERE user_id=? ORDER BY id DESC LIMIT 1) AS roster, (SELECT id FROM privacy_events WHERE user_id=? AND purpose='calendar' ORDER BY id DESC LIMIT 1) AS calendar, (SELECT id FROM shift_swap_contact_consents WHERE user_id=? ORDER BY id DESC LIMIT 1) AS contact").get(id,id,id,id);
 return createHmac('sha256',getJwtSecret()).update(JSON.stringify(['shift-swaps/access/v1',id,qualification,rows,swapPolicyHash,rosterPolicyHash,calendarPolicyHash,contactPolicyHash,authorization.revision()])).digest('hex');
}
export function operationsStatus(id,body){
 if(!enabled(id))fail('Accesso non disponibile.',403);
 if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>20)fail('Elenco operazioni non valido.',400);
 const ids=[...new Set(body.ids.map(validKey))];
 return {items:ids.map(key=>{
  const bundle=prepare('SELECT thread_id FROM shift_swap_thread_revisions WHERE operation_id=? AND author_id=?').get(key,id);
  if(bundle){try{const t=bundleEngine.thread(id,bundle.thread_id);return {id:key,recorded:true,type:'bundle',status:t.status};}catch(e){if(!e.swapStatus)throw e;}}
  const receipt=rosterReceipt(id,key);
  if(receipt)return {id:key,recorded:receipt.result_json!==null,type:'roster',kind:receipt.kind,...(receipt.result_json!==null?{status:'recorded'}:{})};
  const p=prop(key),r=req(key),e=editOperation(key);
  if(e&&req(e.request_id)?.owner_id===id)return {id:key,recorded:true,type:'edit',status:'recorded'};
  if(p&&p.proposer_id===id)return {id:key,recorded:true,type:'proposal',status:p.status};
  if(r&&r.owner_id===id&&!directMarker(key))return {id:key,recorded:true,type:'request',status:r.status};
  // Unknown and non-owned identifiers must be indistinguishable.
  return {id:key,recorded:false};
 })};
}
// The recovery journal belongs to the authenticated account, not to a browser.
const recoveryWindow="created_at>=datetime('now','-7 days')";
const rosterReceiptKinds=new Set(['share','refresh','unshare','activate','sync','stop']);
const rosterReceipt=(id,key)=>prepare('SELECT * FROM shift_swap_roster_receipts WHERE user_id=? AND operation_id=? AND '+recoveryWindow).get(id,key);
const recoveryMarker=(id,key)=>prepare('SELECT 1 FROM shift_swap_recovery WHERE user_id=? AND operation_id=? AND '+recoveryWindow).get(id,key);
// Only counters are retained, never dates, shifts, target ids or policy content.
function rosterReceiptResult(kind,result){
 if(kind==='share')return {shared:result.shared,already:result.already};
 if(kind==='sync')return {updated:result.updated,removed:result.removed};
 return {ok:true};
}
export function recordRosterOperation(id,kind,body,target,apply){
 if(body?.operation_id===undefined)return apply(); // compatibility for older clients
 if(!rosterReceiptKinds.has(kind)||!rosterEnabled(id))fail('Attiva prima il consenso Prospetto.',403);
 const {operation_id,...payload}=body,key=validKey(operation_id);
 const fingerprint=reviewToken({kind,target:target||null,payload});
 return db.transaction(()=>{
  const receipt=rosterReceipt(id,key);
  if(!receipt||receipt.kind!==kind)fail('Riferimento di recupero non valido o scaduto. Riapri il prospetto.');
  if(receipt.result_json!==null){
   if(receipt.input_hash!==fingerprint)fail('Il riferimento appartiene a un’altra operazione.');
   return parse(receipt.result_json);
  }
  if(!recoveryMarker(id,key))fail('Riferimento di recupero chiuso. Riapri il prospetto.');
  const result=rosterReceiptResult(kind,apply());
  prepare('UPDATE shift_swap_roster_receipts SET input_hash=?,result_json=? WHERE user_id=? AND operation_id=?').run(fingerprint,JSON.stringify(result),id,key);
  return result;
 })();
}

export function accountRecovery(id){
 if(!enabled(id))fail('Accesso non disponibile.',403);
 const ids=prepare("SELECT operation_id FROM shift_swap_recovery WHERE user_id=? AND "+recoveryWindow+" ORDER BY created_at,operation_id LIMIT 20").all(id).map(r=>r.operation_id);
 return ids.length?operationsStatus(id,{ids}):{items:[]};
}
export function registerRecovery(id,body){
 if(!enabled(id))fail('Accesso non disponibile.',403);
 const key=validKey(body.id),kind=body.kind;
 if(kind!==undefined&&kind!=='sync')fail('Tipo operazione non valido.',400);
 if(kind!==undefined&&!rosterEnabled(id))fail('Attiva prima il consenso Prospetto.',403);
 return db.transaction(()=>{
  // Expiration applies only to technical recovery markers, never to business records.
  prepare("DELETE FROM shift_swap_recovery WHERE user_id=? AND NOT ("+recoveryWindow+")").run(id);
  prepare("DELETE FROM shift_swap_roster_receipts WHERE user_id=? AND NOT ("+recoveryWindow+")").run(id);
  const old=recoveryMarker(id,key),receipt=rosterReceipt(id,key);
  if((receipt&&receipt.kind!==kind)||(old&&!receipt&&kind!==undefined)||(receipt&&!old))fail('Riferimento già utilizzato o chiuso.');
  if(!old&&prepare('SELECT count(*) n FROM shift_swap_recovery WHERE user_id=?').get(id).n>=20)fail('Controlla e chiudi gli invii da verificare prima di iniziare una nuova operazione.');
  prepare('INSERT OR IGNORE INTO shift_swap_recovery(user_id,operation_id) VALUES(?,?)').run(id,key);
  if(kind!==undefined)prepare('INSERT OR IGNORE INTO shift_swap_roster_receipts(user_id,operation_id,kind) VALUES(?,?,?)').run(id,key,kind);
  return {id:key};
 })();
}
export function acknowledgeRecovery(id,body){
 if(!enabled(id))fail('Accesso non disponibile.',403);
 if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>20)fail('Elenco operazioni non valido.',400);
 const ids=[...new Set(body.ids.map(validKey))];
 return db.transaction(()=>{
  const remove=prepare('DELETE FROM shift_swap_recovery WHERE user_id=? AND operation_id=?');
  for(const key of ids)remove.run(id,key);
  return {ok:true};
 })();
}
export function linkedRequest(id,rid){
 const me=enabled(id),r=req(rid);
 if(!me||!workRequest(r)||directMarker(r.id)||!compatibleProfiles(me,enabled(r.owner_id))||r.status!=='open'||expiredRequest(r)||!wantedCurrent(r,parse(r.offer_json))||!current(r.owner_id,parse(r.offer_json),parse(r.source_json))||locked(r.owner_id,parse(r.offer_json),parse(r.offer_json)))fail('Richiesta non disponibile o non compatibile.',404);
 return {...publicReq(r,enabled(r.owner_id)),own:r.owner_id===id,...(r.owner_id===id?{editable:canEditOffer(id)&&!hasProposals(r.id)}:{})};
}
function publicProposal(id,me,p){
  const r=req(p.request_id);if(!workRequest(r)||parse(p.offer_json).kind!=='work')return [];
  const a=enabled(r.owner_id),b=enabled(p.proposer_id);
  if(!a||!b)return [];
  const isOwner=r.owner_id===id,off=parse(isOwner?r.offer_json:p.offer_json),inc=parse(isOwner?p.offer_json:r.offer_json);
  return [{id:p.id,request_id:r.id,direct:!!directMarker(r.id),isOwner,owner:name(a),proposer:name(b),offered:off,incoming:inc,status:p.status,own_outcome:isOwner?p.owner_outcome:p.proposer_outcome,other_outcome:isOwner?p.proposer_outcome:p.owner_outcome,applied:!!(isOwner?p.owner_applied:p.proposer_applied),other_applied:!!(isOwner?p.proposer_applied:p.owner_applied),...(['pending','agreed','approved'].includes(p.status)?{mail:mailState(r,p)}:{}),comparison:exchangeComparison(off,inc,me.professional_role,ownTerms(proposalRestTerms(r,p),isOwner)),expired:expiredRequest(r)||inc.from<=todayRome()||off.from<=todayRome(),stale:p.status==='pending'&&!livePending(p),legacyVacation:off.kind==='vacation'&&!wantedMatches(parse(r.offer_json),parse(r.wanted_json),parse(p.offer_json))}];
}
export function history(id,query={}){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 const type=query.type||'requests',kind=query.kind||'all',state=query.state||'all',page=Number(query.page||1);
 if(!['requests','proposals'].includes(type)||!['all','work','same','rest'].includes(kind)||!Number.isSafeInteger(page)||page<1||page>100000||!(['all','active','archive'].includes(state)))fail('Filtri dello storico non validi.',400);
 const size=20,today=todayRome(),offset=(page-1)*size;
 const reqActive="(r.status IN ('open','agreed') AND (r.status='agreed' OR (json_extract(r.offer_json,'$.from')>? AND (json_extract(r.wanted_json,'$.to') IS NULL OR json_extract(r.wanted_json,'$.to')>?))))";
 if(type==='requests'){
  const sql="SELECT r.* FROM shift_swap_requests r WHERE r.owner_id=? AND json_extract(r.offer_json,'$.kind')='work' AND NOT EXISTS(SELECT 1 FROM shift_swap_direct d WHERE d.request_id=r.id) AND (? IN ('all','work') OR json_extract(r.wanted_json,'$.mode')=?) AND (CASE ? WHEN 'all' THEN 1 WHEN 'active' THEN "+reqActive+" ELSE NOT "+reqActive+" END) ORDER BY r.created_at DESC,r.id DESC LIMIT ? OFFSET ?";
  const all=prepare(sql).all(id,kind,kind,state,today,today,today,today,size+1,offset);
  return {type,kind,state,page,hasNext:all.length>size,items:all.slice(0,size).map(r=>({...publicReq(r,me),created_at:r.created_at,editable:canEditOffer(id)&&r.status==='open'&&!expiredRequest(r)&&!hasProposals(r.id)}))};
 }
 // History preserves the existing visibility rules. An inactive or revoked
 // peer must not appear through an older page or through pagination counts.
 const propActive="((p.status='agreed' AND NOT (p.owner_applied=1 AND p.proposer_applied=1)) OR (p.status='pending' AND json_extract(r.offer_json,'$.from')>? AND json_extract(p.offer_json,'$.from')>? AND (json_extract(r.wanted_json,'$.to') IS NULL OR json_extract(r.wanted_json,'$.to')>?)) OR (p.status='approved' AND json_extract(r.offer_json,'$.from')>? AND json_extract(p.offer_json,'$.from')>? AND CASE WHEN r.owner_id=? THEN p.owner_applied=0 ELSE p.proposer_applied=0 END))";
 const sql="SELECT p.* FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id JOIN users u ON u.id=CASE WHEN r.owner_id=? THEN p.proposer_id ELSE r.owner_id END JOIN shift_swap_consents c ON c.id=(SELECT max(c2.id) FROM shift_swap_consents c2 WHERE c2.user_id=u.id) WHERE (r.owner_id=? OR p.proposer_id=?) AND u.active=1 AND u.verified=1 AND u.approved_at IS NOT NULL AND u.professional_role IN ('captain','sailor') AND c.choice='accept' AND c.version=? AND c.policy_hash=? AND json_extract(r.offer_json,'$.kind')='work' AND json_extract(p.offer_json,'$.kind')='work' AND (? IN ('all','work') OR json_extract(r.wanted_json,'$.mode')=?) AND (CASE ? WHEN 'all' THEN 1 WHEN 'active' THEN "+propActive+" ELSE NOT "+propActive+" END) ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?";
 const args=[today,today,today,today,today,id];
 const all=prepare(sql).all(id,id,id,swapPolicy.version,swapPolicyHash,kind,kind,state,...args,...args,size+1,offset);
 return {type,kind,state,page,hasNext:all.length>size,items:all.slice(0,size).flatMap(p=>publicProposal(id,me,p).map(v=>({...v,created_at:p.created_at})))};
}
// Account-scoped summary, without colleague identity, email or turn data.
export function swapActivity(id,{allEvents=false}={}){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 const today=todayRome(),calendar=canCalendar(id),visible=new Map();
 const peers=prepare("SELECT p.*,r.owner_id,r.offer_json AS original,r.wanted_json FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id WHERE (r.owner_id=? OR p.proposer_id=?) AND json_extract(r.offer_json,'$.kind')='work' AND json_extract(p.offer_json,'$.kind')='work' AND p.status IN ('pending','agreed','approved')").all(id,id);
 const peerAllowed=p=>{const uid=p.owner_id===id?p.proposer_id:p.owner_id;if(!visible.has(uid))visible.set(uid,compatibleProfiles(me,enabled(uid)));return visible.get(uid);};
 const actionable=peers.filter(p=>{
  if(!peerAllowed(p))return false;
  const owner=p.owner_id===id,original=parse(p.original),incoming=parse(p.offer_json),wanted=parse(p.wanted_json),future=original.from>today&&incoming.from>today&&(!wanted.to||wanted.to>today);
  if(p.status==='pending')return owner&&future&&livePending(p);
  if(p.status==='approved')return future&&calendar&&!(owner?p.owner_applied:p.proposer_applied);
  const mail=mailState({id:p.request_id,owner_id:p.owner_id},p);
  if(mail.sent_declared)return future&&calendar&&!(owner?p.owner_applied:p.proposer_applied);
   return future&&(owner===mail.sender_is_owner||!mail.cc_allowed);
 });
 const events=prepare("SELECT e.id,e.event_type,e.proposal_id,e.created_at,p.status,r.owner_id,p.proposer_id,r.offer_json AS original,p.offer_json AS incoming,EXISTS(SELECT 1 FROM shift_swap_activity_reads ar WHERE ar.user_id=? AND ar.event_id=e.id) AS is_read FROM shift_swap_events e JOIN shift_swap_proposals p ON p.id=e.proposal_id JOIN shift_swap_requests r ON r.id=p.request_id WHERE (r.owner_id=? OR p.proposer_id=?) AND e.actor_id<>? AND json_extract(r.offer_json,'$.kind')='work' AND json_extract(p.offer_json,'$.kind')='work' AND e.event_type IN ('proposed','direct_proposed','accept','reject','withdraw','company_yes','company_no','cancel_agreement','calendar_applied','mail_cc_allow','mail_sent_declared') ORDER BY e.id DESC").all(id,id,id,id).filter(peerAllowed);
 const shown=allEvents?events.filter((e,i)=>!e.is_read||i<100):events.slice(0,100);
 return {account_id:id,actions:actionable.length,unread:shown.filter(e=>!e.is_read).length,events:shown.map(e=>({id:e.id,type:e.event_type==='company_yes'&&e.status==='approved'?'approved':e.event_type,read:!!e.is_read,...(allEvents?{proposal_id:e.proposal_id,created_at:e.created_at,date:parse(e.owner_id===id?e.original:e.incoming).from,code:parse(e.owner_id===id?e.original:e.incoming).code}:{})}))};
}
export function acknowledgeSwapActivity(id,body){
 if(body?.account_id!==id||!Array.isArray(body.ids)||body.ids.length>100||body.ids.some(x=>!Number.isSafeInteger(x)||x<=0))fail('Richiesta non valida per questo account.',400);
 return db.transaction(()=>{
  const allowed=new Set(swapActivity(id).events.map(e=>e.id));
  const insert=prepare('INSERT OR IGNORE INTO shift_swap_activity_reads(user_id,event_id) VALUES(?,?)');
  for(const eventId of new Set(body.ids))if(allowed.has(eventId))insert.run(id,eventId);
  return swapActivity(id);
 })();
}
export function notificationProposal(id,pid){
 const me=enabled(id),p=prop(pid),r=p&&req(p.request_id);
 if(!me||!r||![r.owner_id,p.proposer_id].includes(id)||!compatibleProfiles(me,enabled(r.owner_id===id?p.proposer_id:r.owner_id)))fail('Pratica non disponibile.',404);
 const proposal=publicProposal(id,me,p)[0];if(!proposal)fail('Pratica non disponibile.',404);
 return {proposal,request:proposal.isOwner&&!proposal.direct?{...publicReq(r,me),editable:canEditOffer(id)&&r.status==='open'&&!hasProposals(r.id)}:null};
}
export function personalPractices(id,query={}){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 const buckets=['todo','active','closed'],selected=query.bucket||'auto',page=Number(query.page||1);
 if(!['auto',...buckets].includes(selected)||!Number.isSafeInteger(page)||page<1||page>100000)fail('Pagina non valida.',400);
 const calendar=canCalendar(id),today=todayRome(),groups=new Map(),peers=new Map();
 const own=prepare("SELECT * FROM shift_swap_requests WHERE owner_id=? AND json_extract(offer_json,'$.kind')='work' AND NOT EXISTS(SELECT 1 FROM shift_swap_direct d WHERE d.request_id=shift_swap_requests.id) ORDER BY created_at DESC,id").all(id);
 for(const row of own)groups.set(row.id,{id:row.id,row,own:true,proposals:[],bundles:[],created_at:row.created_at});
 const proposals=prepare("SELECT p.* FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id WHERE (r.owner_id=? OR p.proposer_id=?) AND json_extract(r.offer_json,'$.kind')='work' AND json_extract(p.offer_json,'$.kind')='work' ORDER BY p.created_at DESC,p.id").all(id,id);
 for(const p of proposals){
  const row=groups.get(p.request_id)?.row||req(p.request_id),owner=row.owner_id===id,peer=owner?p.proposer_id:row.owner_id;
  if(!peers.has(peer))peers.set(peer,enabled(peer));
  if(!compatibleProfiles(me,peers.get(peer)))continue;
  const key=owner&&!directMarker(row.id)?row.id:p.id;
  if(!groups.has(key))groups.set(key,{id:key,row,own:false,proposals:[],created_at:p.created_at});
  const group=groups.get(key),offered=parse(owner?row.offer_json:p.offer_json),incoming=parse(owner?p.offer_json:row.offer_json);
  const expired=expiredRequest(row)||offered.from<=today||incoming.from<=today;
  const stale=p.status==='pending'&&!expired&&!livePending(p);
  const done=!!(p.owner_applied&&p.proposer_applied),applied=!!(owner?p.owner_applied:p.proposer_applied);
  const mail=p.status==='agreed'?mailState(row,p):null;
  const todo=!expired&&!stale&&(p.status==='pending'&&owner||p.status==='agreed'&&!done&&(mail.sent_declared?calendar&&!applied:owner===mail.sender_is_owner||!mail.cc_allowed)||p.status==='approved'&&calendar&&!applied);
  const active=!expired&&!stale&&(p.status==='pending'||['agreed','approved'].includes(p.status)&&!done);
  group.proposals.push({p,todo,active});if(p.created_at>group.created_at)group.created_at=p.created_at;
 }
 const lists={todo:[],active:[],closed:[]};
 const date=String(query.date||''),month=String(query.month||''),kind=String(query.kind||''),line=String(query.line||'');
 const bundleMatches=bundle=>{
  const dates=bundle.exchanges.flatMap(x=>[x.own_date,x.other_date]);
  return !(date&&!dates.includes(date)||month&&!dates.some(d=>d.startsWith(month))||kind&&!bundle.exchanges.some(x=>(x.own_date===x.other_date?'same':'rest')===kind)||line&&!bundle.exchanges.some(x=>x.own?.line===line)||!bundle.exchanges.some(x=>x.own&&matchesTime(x.own,query)));
 };
 for(const bundle of bundleEngine.list(id)){
  const group=bundle.offer_id&&groups.get(bundle.offer_id);
  if(group?.own){group.bundles.push(bundle);if(bundle.created_at>group.created_at)group.created_at=bundle.created_at;}
  else if(bundleMatches(bundle))lists[bundle.bucket].push({id:bundle.id,bundle,proposals:[],created_at:bundle.created_at});
 }
 for(const g of groups.values()){
  const offer=g.own?parse(g.row.offer_json):parse(g.row.owner_id===id?g.row.offer_json:g.proposals[0].p.offer_json),wanted=parse(g.row.wanted_json);
  if((date&&(date<offer.from||date>offer.to)||month&&(offer.from.slice(0,7)>month||offer.to.slice(0,7)<month)||kind&&wanted.mode!==kind||line&&offer.line!==line||!matchesTime(offer,query))&&!g.bundles?.some(bundleMatches))continue;
  const request=g.own?publicReq(g.row,me):null;
  g.request=request;const open=request?.status==='open'&&!request.expired;
  const bucket=g.bundles?.some(x=>x.bucket==='todo')||g.proposals.some(x=>x.todo)||open&&request.stale?'todo':g.bundles?.some(x=>x.bucket==='active')||g.proposals.some(x=>x.active)||open?'active':'closed';
  lists[bucket].push(g);
 }
 for(const values of Object.values(lists))values.sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));
 const counts=Object.fromEntries(buckets.map(k=>[k,lists[k].length]));
 const focus=typeof query.focus==='string'?query.focus:'';
 const found=focus?buckets.flatMap(k=>lists[k].map((g,i)=>({k,g,i}))).find(x=>x.g.id===focus||x.g.proposals.some(v=>v.p.id===focus)||x.g.bundles?.some(v=>v.id===focus)):null;
 const bucket=found?.k||(selected==='auto'?(buckets.find(k=>counts[k])||'todo'):selected);
 const size=20,actualPage=found?Math.floor(found.i/size)+1:Math.min(page,Math.max(1,Math.ceil(counts[bucket]/size)));
 const items=lists[bucket].slice((actualPage-1)*size,actualPage*size).map(g=>g.bundle?({id:g.id,bundle:g.bundle,request:null,proposals:[]}):({id:g.id,request:g.request?{...g.request,editable:canEditOffer(id)&&g.row.status==='open'&&!g.request.expired&&!hasProposals(g.row.id)}:null,proposals:g.proposals.flatMap(({p})=>publicProposal(id,me,p)),bundles:g.bundles||[]}));
 return {bucket,page:actualPage,counts,hasNext:actualPage*size<counts[bucket],items};
}
export function board(id){
 const me=enabled(id);if(!me)fail('Accesso non disponibile.',403);
 const today=todayRome(),preferences=prefs(id);
 const own=prepare("SELECT * FROM shift_swap_requests WHERE owner_id=? AND json_extract(offer_json,'$.kind')='work' AND id NOT IN (SELECT request_id FROM shift_swap_direct) ORDER BY CASE WHEN status IN ('open','agreed') AND json_extract(offer_json,'$.from')>? THEN 0 ELSE 1 END,created_at DESC,id LIMIT 100").all(id,today);
 const requests=prepare("SELECT r.* FROM shift_swap_requests r JOIN users u ON u.id=r.owner_id JOIN shift_swap_consents c ON c.id=(SELECT max(c2.id) FROM shift_swap_consents c2 WHERE c2.user_id=u.id) WHERE r.status='open' AND json_extract(r.offer_json,'$.kind')='work' AND r.id NOT IN (SELECT request_id FROM shift_swap_direct) AND r.owner_id<>? AND u.active=1 AND u.verified=1 AND u.approved_at IS NOT NULL AND u.professional_role=? AND c.choice='accept' AND c.version=? AND c.policy_hash=? AND json_extract(r.offer_json,'$.from')>? AND (json_extract(r.wanted_json,'$.to') IS NULL OR json_extract(r.wanted_json,'$.to')>?) ORDER BY r.created_at DESC,r.id LIMIT 500").all(id,me.professional_role,swapPolicy.version,swapPolicyHash,today,today);
 // All memoization is local to this synchronous read. No user/consent/shift
 // object survives the response, and no mutation uses these snapshots.
 const users=new Map([[id,me]]),locks=new Map();
 const colleague=uid=>{if(!users.has(uid))users.set(uid,enabled(uid));return users.get(uid);};
 const isLocked=(uid,off,inc)=>{if(!locks.has(uid))locks.set(uid,lockOffers(activeLocks(uid)));return overlapsLock(locks.get(uid),off,inc);};
 function evaluate(r,u){
  const offer=parse(r.offer_json),wanted=parse(r.wanted_json),sources=parse(r.source_json);
  const expired=offer.from<=today||!!wanted.to&&wanted.to<=today;
  const active=r.status==='open'?activeWanted(r,offer,isLocked):null;
  const stale=r.status==='open'&&!expired&&(!current(r.owner_id,offer,sources)||!active);
  const available=r.status==='open'&&!expired&&!stale&&!isLocked(r.owner_id,offer,offer);
  return {r,offer,wanted:active||wanted,sources,available,view:{id:r.id,owner:name(u),offer,wanted:active||wanted,status:r.status,expired,stale}};
 }
 const available=[];
 for(const r of requests){const u=colleague(r.owner_id);if(!compatibleProfiles(me,u))continue;const item=evaluate(r,u);if(item.available)available.push(item);}
 const myItems=own.map(r=>evaluate(r,me)),myOpen=myItems.filter(m=>m.available);
 const matches=preferences.matching?available.filter(a=>myOpen.some(m=>mutualMatch(m,a)&&!isLocked(id,m.offer,a.offer)&&!isLocked(a.r.owner_id,a.offer,m.offer)&&screen(id,m.offer,a.offer,m.sources).status==='unknown'&&screen(a.r.owner_id,a.offer,m.offer,a.sources).status==='unknown')):[];
 const proposals=prepare("SELECT p.* FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id WHERE (r.owner_id=? OR p.proposer_id=?) AND json_extract(r.offer_json,'$.kind')='work' AND json_extract(p.offer_json,'$.kind')='work' ORDER BY CASE WHEN p.status IN ('pending','agreed') THEN 0 ELSE 1 END,p.created_at DESC,p.id LIMIT 200").all(id,id).flatMap(p=>publicProposal(id,me,p));
 return {operation_scope:operationScope(id),bundle_actions:bundleEngine.activity(id).actions,draft:accountDraftSummary(id),board:available.map(a=>a.view),compatible:matches.map(a=>a.view),mine:myItems.map(m=>({...m.view,editable:canEditOffer(id)&&m.r.status==='open'&&!m.view.expired&&!hasProposals(m.r.id)})),proposals,preferences,calendar:canCalendar(id)};
}

// All new negotiations use these same validation, recurrence and allowance engines.
export const bundleEngine=makeBundleEngine({prepare,fail,enabled,canCalendar,user,name,rows,projectedRows,calendarOffer,rosterOffer,sharedCurrent,shared,activeWanted,req,lockCheck,intersects,reviewToken,validKey,materializeRules,syncAutoRosterAfterCalendar,rosterEnabled,currentSharesInRange,directMarker,current});
