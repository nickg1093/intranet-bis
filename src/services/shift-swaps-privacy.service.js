import { createHash } from 'node:crypto';
import db from '../config/database.js';
export const swapPolicy = Object.freeze({
 version:'2026-12-05.2',
 title:'Cambio turno',
 text:'Funzione facoltativa BETA, indipendente dall’azienda. Con il consenso, nome, cognome, mansione, turno offerto e criteri desiderati delle richieste sono visibili ai soli colleghi verificati aderenti della stessa mansione. Una trattativa privata può includere più giornate con lo stesso collega; le revisioni, gli scambi dichiarati, gli accordi e gli esiti sono riservati ai due partecipanti. Non vengono condivisi note, indennità individuali, ferie, assenze, email, matricola o calendario privato completo. La condivisione continuativa e la reperibilità diretta richiedono scelte distinte. Il matching è facoltativo; la verifica facoltativa dei conflitti delle offerte richiede il consenso Calendario. Per completare una trattativa concordata nei calendari entrambi devono avere il Calendario attivo, dichiarare l’esito aziendale positivo e confermare la propria anteprima: tutte le giornate di entrambi vengono aggiornate insieme. Gli accordi tra colleghi non equivalgono ad autorizzazione aziendale. Titolare e diritti: informativa Privacy di ALI Utility. Il database remoto è cifrato AES-256-GCM, non end-to-end. Le richieste restano nell’archivio attivo finché cancellate o revocate. La revoca elimina richieste, trattative, revisioni, proposte e storico collegati anche dalla vista degli altri partecipanti, disattiva matching, reperibilità e condivisione, senza modificare i calendari personali. Le copie pregresse richiedono bonifica separata. La revoca non pregiudica la liceità del trattamento precedente.'
});
export const swapPolicyHash=createHash('sha256').update(JSON.stringify(swapPolicy)).digest('hex');
// Keep the signed historical consent immutable; display the current procedure separately.
export const swapPolicyDisplayText=swapPolicy.text.replace('Funzione facoltativa BETA,','Funzione facoltativa,').replace('Per completare una trattativa concordata nei calendari entrambi devono avere il Calendario attivo, dichiarare l’esito aziendale positivo e confermare la propria anteprima: tutte le giornate di entrambi vengono aggiornate insieme.','Per completare una trattativa concordata entrambi devono avere il Calendario attivo; dopo l’accordo, la conferma dell’invio dell’email da parte dell’incaricato aggiorna entrambi i calendari insieme.');
// Information supplement only: the existing consent scope and hash are unchanged.
// Permission to disclose the registered email is recorded separately per agreement.
export const swapPolicyMailNotice=Object.freeze({
 version:'2026-12-06.mail.5',
 text:'Procedura attuale: da Prospetto o proposta diretta l’incaricato è chi ha avviato la pratica, in Bacheca l’autore dell’offerta; gli accordi già accettati mantengono il proprio incaricato. L’email del collega è inserita in Cc solo con la sua autorizzazione per l’accordo, verificata dal server e revocabile prima dell’invio. È visibile soltanto all’incaricato, non in Bacheca, Prospetto o storico. La bozza è indirizzata all’ufficio competente e si apre nell’app di posta; l’utente la invia personalmente. Si registrano consenso Cc e dichiarazione di invio, non consegna o contenuto inviato. La revoca non ritira copie già aperte o spedite. Non sono inclusi note, indennità o altri dati privati del calendario. La procedura a due conferme descritta nella versione storica è sostituita da una sola azione finale dell’incaricato: dopo l’accordo, dichiara di aver inviato l’email e conferma il cambio. Entrambi i calendari sono aggiornati insieme soltanto se le giornate e i consensi pertinenti sono ancora validi. L’app non attesta l’autorizzazione ufficiale. Non occorre una nuova accettazione generale: restano necessari i consensi pertinenti e l’accordo tra colleghi.'
});
let swapConsentStatement,rosterConsentStatement;
export function swapConsent(id) {
 swapConsentStatement??=db.prepare('SELECT choice,version,policy_hash,created_at FROM shift_swap_consents WHERE user_id=? ORDER BY id DESC LIMIT 1');
 const row=swapConsentStatement.get(id);
 return {choice:row?.version===swapPolicy.version&&row.policy_hash===swapPolicyHash?row.choice:'unset',created_at:row?.created_at||null,previous:row?.choice||'unset'};
}
export const rosterPolicy=Object.freeze({
 version:'2026-12-04.roster.6',
 text:'Condivisione facoltativa, completa e continuativa: attivando il Prospetto condividi automaticamente tutte le giornate future ammissibili del calendario personale (da domani fino a 366 giorni, finestra mobile), anche aggiunte o modificate successivamente. I colleghi verificati aderenti della stessa qualifica, indipendentemente dal gruppo, vedono nome, cognome, qualifica, data, codice del turno riconosciuto (oppure la sola dicitura Turno fuori catalogo senza il codice personale), orari e ore retribuite, oppure riposo ordinario o compensativo. I riposi ordinari e compensativi possono essere spostati tramite un cambio tra due giornate lavorative e di riposo; ciascun partecipante conserva il proprio tipo di riposo. Gli accordi richiedono comunque l’autorizzazione aziendale. Ferie, malattia, infortuni, altre assenze, note, indennità personali, matricola ed email non vengono condivisi; le giornate non univoche e i turni con orari non validi restano esclusi. Non è possibile scegliere singole giornate: puoi disattivare tutta la condivisione in qualsiasi momento. La revoca rimuove le giornate condivise e le proposte dirette ancora in attesa; gli accordi già accettati restano disciplinati dal consenso Bacheca. I consensi precedenti non autorizzano questa nuova modalità. La cancellazione delle copie pregresse segue la procedura di bonifica dell’archivio cifrato. Non è un prospetto ufficiale aziendale.'
});
export const rosterPolicyHash=createHash('sha256').update(JSON.stringify(rosterPolicy)).digest('hex');
export function rosterConsent(id){
 rosterConsentStatement??=db.prepare('SELECT choice,version,policy_hash,created_at FROM shift_swap_roster_consents WHERE user_id=? ORDER BY id DESC LIMIT 1');
 const row=rosterConsentStatement.get(id);
 return {choice:row?.version===rosterPolicy.version&&row.policy_hash===rosterPolicyHash?row.choice:'unset',created_at:row?.created_at||null,previous:row?.choice||'unset'};
}
export const contactPolicy=Object.freeze({
 version:'2026-12-05.contact.1',
 text:'Reperibilità facoltativa per proposte dirette: i colleghi verificati aderenti della stessa mansione possono selezionare nome, cognome e mansione per invitarti a una trattativa privata anche se non condividi il calendario. Non vengono resi disponibili turni privati, contatti, email o matricola. Puoi rispondere indicando personalmente le giornate che vuoi proporre. La revoca rimuove la reperibilità e gli inviti diretti ricevuti ancora in attesa; gli accordi già accettati restano disciplinati dal consenso Cambio turno. Le offerte pubbliche e le giornate condivise volontariamente conservano la propria visibilità. Le copie pregresse richiedono bonifica separata.'
});
export const contactPolicyHash=createHash('sha256').update(JSON.stringify(contactPolicy)).digest('hex');
export function contactConsent(id){
 const row=db.prepare('SELECT choice,version,policy_hash,created_at FROM shift_swap_contact_consents WHERE user_id=? ORDER BY id DESC LIMIT 1').get(id);
 return {choice:row?.version===contactPolicy.version&&row.policy_hash===contactPolicyHash?row.choice:'unset',created_at:row?.created_at||null,previous:row?.choice||'unset'};
}
export function recordContactConsent(id,choice,version,hash){
 if(!['accept','revoke'].includes(choice)||version!==contactPolicy.version||hash!==contactPolicyHash)return false;
 db.transaction(()=>{
  if(choice==='revoke'){
   db.prepare("DELETE FROM shift_swap_threads WHERE b_id=? AND origin='direct' AND status='pending'").run(id);
   if(contactConsent(id).previous==='accept')db.prepare("INSERT INTO privacy_erasure_jobs(user_id,purpose) VALUES(?,'shift_swaps')").run(id);
  }
  if(contactConsent(id).choice!==choice)db.prepare('INSERT INTO shift_swap_contact_consents(user_id,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?)').run(id,choice,version,hash,JSON.stringify(contactPolicy));
 })();return true;
}
export function purgeRoster(id){
 db.prepare("DELETE FROM shift_swap_threads WHERE status='pending' AND ((a_id=? AND (origin='roster' OR EXISTS(SELECT 1 FROM json_each(exchanges_json) WHERE json_extract(value,'$.a.source')='share' OR json_extract(value,'$.a_rest.source')='share'))) OR (b_id=? AND (origin='roster' OR EXISTS(SELECT 1 FROM json_each(exchanges_json) WHERE json_extract(value,'$.b.source')='share' OR json_extract(value,'$.b_rest.source')='share'))))").run(id,id);
 db.prepare('DELETE FROM shift_swap_recovery WHERE user_id=? AND operation_id IN (SELECT operation_id FROM shift_swap_roster_receipts WHERE user_id=?)').run(id,id);
 db.prepare('DELETE FROM shift_swap_roster_receipts WHERE user_id=?').run(id);
 db.prepare('DELETE FROM shift_swap_roster_auto WHERE user_id=?').run(id);
 db.prepare("DELETE FROM shift_swap_requests WHERE status='open' AND id IN (SELECT d.request_id FROM shift_swap_direct d JOIN shift_swap_roster s ON s.id=d.target_share OR s.id=d.target_rest_share WHERE s.user_id=?)").run(id);
 db.prepare('DELETE FROM shift_swap_roster WHERE user_id=?').run(id);
}
export function recordRosterConsent(id,choice,version,hash){
 if(!['accept','revoke'].includes(choice)||version!==rosterPolicy.version||hash!==rosterPolicyHash)return false;
 db.transaction(()=>{
  if(choice==='revoke'){purgeRoster(id);if(rosterConsent(id).choice!=='revoke')db.prepare("INSERT INTO privacy_erasure_jobs(user_id,purpose) VALUES(?,'shift_swaps')").run(id);}
  if(rosterConsent(id).choice!==choice)db.prepare('INSERT INTO shift_swap_roster_consents(user_id,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?)').run(id,choice,version,hash,JSON.stringify(rosterPolicy));
 })();return true;
}
export function purgeSwaps(id) {
 db.prepare('DELETE FROM shift_swap_threads WHERE a_id=? OR b_id=?').run(id,id);
 if(contactConsent(id).previous==='accept')recordContactConsent(id,'revoke',contactPolicy.version,contactPolicyHash);
 db.prepare('DELETE FROM shift_swap_drafts WHERE user_id=?').run(id);
 purgeRoster(id);
 if(rosterConsent(id).previous==='accept')recordRosterConsent(id,'revoke',rosterPolicy.version,rosterPolicyHash);
 db.prepare('DELETE FROM shift_swap_requests WHERE id IN (SELECT d.request_id FROM shift_swap_direct d JOIN shift_swap_proposals p ON p.request_id=d.request_id WHERE p.proposer_id=?)').run(id);
 db.prepare('DELETE FROM shift_swap_proposals WHERE proposer_id=?').run(id);
 db.prepare('DELETE FROM shift_swap_requests WHERE owner_id=?').run(id);
 // If a proposer was erased after agreement, close the orphaned request.
 db.prepare("UPDATE shift_swap_requests SET status='cancelled' WHERE status IN ('agreed','closed') AND NOT EXISTS (SELECT 1 FROM shift_swap_proposals p WHERE p.request_id=shift_swap_requests.id AND p.status IN ('agreed','approved','refused'))").run();
 db.prepare('DELETE FROM shift_swap_preferences WHERE user_id=?').run(id);
 db.prepare('DELETE FROM shift_swap_activity_reads WHERE user_id=?').run(id);
 db.prepare('DELETE FROM shift_swap_recovery WHERE user_id=?').run(id);
 db.prepare('DELETE FROM shift_swap_events WHERE actor_id=?').run(id);
}
export function recordSwapConsent(id,choice,version,hash) {
 if(!['accept','deny','revoke'].includes(choice)||version!==swapPolicy.version||hash!==swapPolicyHash) return false;
 if(choice==='deny'&&swapConsent(id).previous==='accept') return false;
 db.transaction(()=>{
  if(choice==='revoke') {
   purgeSwaps(id);
   if(swapConsent(id).previous!=='revoke') db.prepare("INSERT INTO privacy_erasure_jobs(user_id,purpose) VALUES(?,'shift_swaps')").run(id);
  }
  if(swapConsent(id).choice!==choice) db.prepare('INSERT INTO shift_swap_consents(user_id,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?)').run(id,choice,version,hash,JSON.stringify(swapPolicy));
 })();
 return true;
}
function exportThreads(id){
 const sanitize=(raw,own)=>JSON.parse(raw).map(x=>{const p=own==='a'?'b':'a';return {own_date:x[own+'_date'],other_date:x[p+'_date'],own:x[own]?.offer||null,other:x[p]?.offer||null,own_rest:x[own+'_rest']?.offer||null,other_rest:x[p+'_rest']?.offer||null};});
 return db.prepare('SELECT * FROM shift_swap_threads WHERE a_id=? OR b_id=? ORDER BY created_at,id').all(id,id).map(t=>{
  const own=t.a_id===id?'a':'b',p=own==='a'?'b':'a';
  return {id:t.id,origin:t.origin,status:t.status,revision:t.revision,created_at:t.created_at,updated_at:t.updated_at,exchanges:sanitize(t.exchanges_json,own),own_outcome:t['outcome_'+own],other_outcome:t['outcome_'+p],mail_sent:!!t.mail_sent,cc_allowed:!!t.cc_allowed,own_calendar_confirmation:t['confirm_'+own]?JSON.parse(t['confirm_'+own]).options:null,
   revisions:db.prepare('SELECT revision,author_id,exchanges_json,created_at FROM shift_swap_thread_revisions WHERE thread_id=? ORDER BY revision').all(t.id).map(r=>({revision:r.revision,author:r.author_id===id?'self':'colleague',exchanges:sanitize(r.exchanges_json,own),created_at:r.created_at})),
   events:db.prepare('SELECT revision,event_type,actor_id,created_at FROM shift_swap_thread_events WHERE thread_id=? ORDER BY id').all(t.id).map(e=>({revision:e.revision,type:e.event_type,actor:e.actor_id===id?'self':'colleague',created_at:e.created_at}))};
 });
}
export function exportSwaps(id) {
 const consents=db.prepare('SELECT choice,version,policy_hash,policy_text,created_at FROM shift_swap_consents WHERE user_id=? ORDER BY id').all(id);
 if(!consents.length&&!db.prepare('SELECT 1 FROM shift_swap_appearance WHERE user_id=?').get(id))return null;
 return {consents,contact_consents:db.prepare('SELECT choice,version,policy_hash,policy_text,created_at FROM shift_swap_contact_consents WHERE user_id=? ORDER BY id').all(id),trattative:exportThreads(id),activity_reads:db.prepare('SELECT event_id,read_at FROM shift_swap_activity_reads WHERE user_id=? ORDER BY event_id').all(id),draft:db.prepare('SELECT revision,payload_json,updated_at FROM shift_swap_drafts WHERE user_id=?').get(id)||null,appearance:db.prepare('SELECT theme FROM shift_swap_appearance WHERE user_id=?').get(id)||null,recovery:db.prepare('SELECT operation_id,created_at FROM shift_swap_recovery WHERE user_id=? ORDER BY created_at,operation_id').all(id),roster_receipts:db.prepare('SELECT operation_id,kind,result_json,created_at FROM shift_swap_roster_receipts WHERE user_id=? ORDER BY created_at,operation_id').all(id),roster_auto:db.prepare('SELECT date_from,date_to,policy_version,policy_hash,created_at FROM shift_swap_roster_auto WHERE user_id=?').get(id)||null,roster_exclusions:db.prepare('SELECT shift_date FROM shift_swap_roster_exclusions WHERE user_id=? ORDER BY shift_date').all(id),roster_consents:db.prepare('SELECT choice,version,policy_hash,policy_text,created_at FROM shift_swap_roster_consents WHERE user_id=? ORDER BY id').all(id),roster:db.prepare('SELECT id,shift_date,offer_json,source_json,created_at FROM shift_swap_roster WHERE user_id=?').all(id),preferences:db.prepare('SELECT matching,calendar_check FROM shift_swap_preferences WHERE user_id=?').get(id)||null,
 rest_terms:db.prepare('SELECT t.proposal_id,t.owner_kind,t.proposer_kind FROM shift_swap_rest_terms t JOIN shift_swap_proposals p ON p.id=t.proposal_id JOIN shift_swap_requests r ON r.id=p.request_id WHERE r.owner_id=? OR p.proposer_id=?').all(id,id),
 edits:db.prepare('SELECT e.id,e.request_id,e.created_at FROM shift_swap_edits e JOIN shift_swap_requests r ON r.id=e.request_id WHERE r.owner_id=?').all(id),
 requests:db.prepare('SELECT id,offer_json,wanted_json,source_json,status,created_at FROM shift_swap_requests WHERE owner_id=?').all(id),
 proposals:db.prepare('SELECT id,request_id,offer_json,source_json,status,proposer_outcome,proposer_applied,created_at FROM shift_swap_proposals WHERE proposer_id=?').all(id),
 received:db.prepare('SELECT p.id,p.request_id,p.status,p.owner_outcome,p.owner_applied,p.created_at FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id WHERE r.owner_id=?').all(id),
 events:db.prepare('SELECT request_id,proposal_id,event_type,created_at FROM shift_swap_events WHERE actor_id=?').all(id)};
}

export function unlinkSwapCalendar(id){
 db.prepare("DELETE FROM shift_swap_threads WHERE (a_id=? OR b_id=?) AND status IN ('pending','agreed','approved')").run(id,id);
 db.prepare('DELETE FROM shift_swap_drafts WHERE user_id=? AND calendar_linked=1').run(id);
 if(rosterConsent(id).previous==='accept')recordRosterConsent(id,'revoke',rosterPolicy.version,rosterPolicyHash);else purgeRoster(id);
 db.prepare("UPDATE shift_swap_preferences SET calendar_check=0 WHERE user_id=?").run(id);
 const linked=db.prepare("SELECT id,status FROM shift_swap_requests WHERE owner_id=? AND source_json<>'[]'").all(id);
 for(const r of linked){
  db.prepare("UPDATE shift_swap_requests SET source_json='[]',status=CASE WHEN status IN ('open','agreed') THEN 'cancelled' ELSE status END WHERE id=?").run(r.id);
  if(['open','agreed'].includes(r.status))db.prepare("UPDATE shift_swap_proposals SET status='withdrawn' WHERE request_id=? AND status IN ('pending','agreed')").run(r.id);
 }
 const props=db.prepare("SELECT id,request_id,status FROM shift_swap_proposals WHERE proposer_id=? AND source_json<>'[]'").all(id);
 for(const p of props){
  db.prepare("UPDATE shift_swap_proposals SET source_json='[]',status=CASE WHEN status IN ('pending','agreed') THEN 'withdrawn' ELSE status END WHERE id=?").run(p.id);
  if(p.status==='agreed')db.prepare("UPDATE shift_swap_requests SET status='cancelled' WHERE id=? AND status='agreed'").run(p.request_id);
 }
}
