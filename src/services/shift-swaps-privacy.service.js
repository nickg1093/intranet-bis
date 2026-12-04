import { createHash } from 'node:crypto';
import db from '../config/database.js';
export const swapPolicy = Object.freeze({
 version:'2026-12-04.2',
 title:'Bacheca Cambi Turno e Riposo',
 text:'Funzione facoltativa BETA, indipendente dall’azienda. Con il consenso, nome, cognome, qualifica, turno offerto e riposo da spostare e criteri desiderati delle richieste sono visibili ai colleghi verificati che hanno aderito. Le proposte e gli esiti sono visibili soltanto ai partecipanti. Non sono condivisi calendario completo, note, indennità individuali, ferie o assenze, email e matricola. Il matching è facoltativo; la verifica del proprio calendario richiede una scelta ulteriore e il consenso Calendario. Gli accordi non costituiscono autorizzazione aziendale. Titolare e diritti: vedi informativa Privacy di ALI Utility. Il database remoto è cifrato AES-256-GCM, non end-to-end. Le richieste restano nell’archivio attivo finché non vengono cancellate o viene revocato il consenso; la revoca elimina richieste, proposte e storico collegati anche dalla vista dei colleghi e disabilita il matching, senza modificare il calendario personale. Le copie pregresse richiedono la procedura di bonifica dell’archivio. La revoca non pregiudica la liceità del trattamento precedente.'
});
export const swapPolicyHash=createHash('sha256').update(JSON.stringify(swapPolicy)).digest('hex');
// Information supplement only: the existing consent scope and hash are unchanged.
// Permission to disclose the registered email is recorded separately per agreement.
export const swapPolicyMailNotice=Object.freeze({
 version:'2026-12-04.mail.2',
 text:'Richiesta di autorizzazione via email (facoltativa): dopo un accordo, chi ha pubblicato l’annuncio oppure chi ha iniziato la proposta diretta può preparare una bozza (gli accordi già accettati conservano l’incaricato precedente) indirizzata a cambioturno@alilaguna.it con i dati necessari del cambio. L’indirizzo email di registrazione dell’altro partecipante è inserito in Cc esclusivamente con la sua autorizzazione per quello specifico accordo; è accessibile soltanto al collega incaricato dell’invio. Non è pubblicato nella bacheca, nel prospetto o nello storico. La scelta può essere revocata prima dell’invio; la revoca non può ritirare una bozza già aperta o una mail già spedita. Il consenso viene verificato dal server quando viene preparata la bozza; il messaggio viene aperto nell’app di posta del dispositivo e inviato esclusivamente dall’utente, non da ALI Utility. Il sistema registra il consenso Cc e la dichiarazione di invio, non la consegna né il contenuto della posta inviata. Dopo la dichiarazione entrambi possono aggiornare il proprio calendario personale, previa verifica: ciò non costituisce autorizzazione aziendale. In caso di mancata autorizzazione occorre correggere il calendario. Non sono inclusi note, indennità individuali o altri dati del calendario personale. Il consenso già espresso per i cambi turno resta valido: non è richiesta una nuova accettazione generale.'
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
export function purgeRoster(id){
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
export function exportSwaps(id) {
 const consents=db.prepare('SELECT choice,version,policy_hash,policy_text,created_at FROM shift_swap_consents WHERE user_id=? ORDER BY id').all(id);
 if(!consents.length&&!db.prepare('SELECT 1 FROM shift_swap_appearance WHERE user_id=?').get(id))return null;
 return {consents,activity_reads:db.prepare('SELECT event_id,read_at FROM shift_swap_activity_reads WHERE user_id=? ORDER BY event_id').all(id),draft:db.prepare('SELECT revision,payload_json,updated_at FROM shift_swap_drafts WHERE user_id=?').get(id)||null,appearance:db.prepare('SELECT theme FROM shift_swap_appearance WHERE user_id=?').get(id)||null,recovery:db.prepare('SELECT operation_id,created_at FROM shift_swap_recovery WHERE user_id=? ORDER BY created_at,operation_id').all(id),roster_receipts:db.prepare('SELECT operation_id,kind,result_json,created_at FROM shift_swap_roster_receipts WHERE user_id=? ORDER BY created_at,operation_id').all(id),roster_auto:db.prepare('SELECT date_from,date_to,policy_version,policy_hash,created_at FROM shift_swap_roster_auto WHERE user_id=?').get(id)||null,roster_exclusions:db.prepare('SELECT shift_date FROM shift_swap_roster_exclusions WHERE user_id=? ORDER BY shift_date').all(id),roster_consents:db.prepare('SELECT choice,version,policy_hash,policy_text,created_at FROM shift_swap_roster_consents WHERE user_id=? ORDER BY id').all(id),roster:db.prepare('SELECT id,shift_date,offer_json,source_json,created_at FROM shift_swap_roster WHERE user_id=?').all(id),preferences:db.prepare('SELECT matching,calendar_check FROM shift_swap_preferences WHERE user_id=?').get(id)||null,
 rest_terms:db.prepare('SELECT t.proposal_id,t.owner_kind,t.proposer_kind FROM shift_swap_rest_terms t JOIN shift_swap_proposals p ON p.id=t.proposal_id JOIN shift_swap_requests r ON r.id=p.request_id WHERE r.owner_id=? OR p.proposer_id=?').all(id,id),
 edits:db.prepare('SELECT e.id,e.request_id,e.created_at FROM shift_swap_edits e JOIN shift_swap_requests r ON r.id=e.request_id WHERE r.owner_id=?').all(id),
 requests:db.prepare('SELECT id,offer_json,wanted_json,source_json,status,created_at FROM shift_swap_requests WHERE owner_id=?').all(id),
 proposals:db.prepare('SELECT id,request_id,offer_json,source_json,status,proposer_outcome,proposer_applied,created_at FROM shift_swap_proposals WHERE proposer_id=?').all(id),
 received:db.prepare('SELECT p.id,p.request_id,p.status,p.owner_outcome,p.owner_applied,p.created_at FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id WHERE r.owner_id=?').all(id),
 events:db.prepare('SELECT request_id,proposal_id,event_type,created_at FROM shift_swap_events WHERE actor_id=?').all(id)};
}

export function unlinkSwapCalendar(id){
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
