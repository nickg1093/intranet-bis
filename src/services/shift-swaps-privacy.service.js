import { createHash } from 'node:crypto';
import db from '../config/database.js';
export const swapPolicy = Object.freeze({
 version:'2026-12-04.1',
 title:'Bacheca Cambi Turno e Ferie',
 text:'Funzione facoltativa BETA, indipendente dall’azienda. Con il consenso, nome, cognome, qualifica, turno o periodo di ferie offerto e criteri desiderati delle richieste sono visibili ai colleghi verificati che hanno aderito. Le proposte e gli esiti sono visibili soltanto ai partecipanti. Non sono condivisi calendario completo, note, indennità individuali, altre ferie o assenze, email e matricola. Il matching è facoltativo; la verifica del proprio calendario richiede una scelta ulteriore e il consenso Calendario. Gli accordi non costituiscono autorizzazione aziendale. Titolare e diritti: vedi informativa Privacy di ALI Utility. Il database remoto è cifrato AES-256-GCM, non end-to-end. Le richieste restano nell’archivio attivo finché non vengono cancellate o viene revocato il consenso; la revoca elimina richieste, proposte e storico collegati anche dalla vista dei colleghi e disabilita il matching, senza modificare il calendario personale. Le copie pregresse richiedono la procedura di bonifica dell’archivio. La revoca non pregiudica la liceità del trattamento precedente.'
});
export const swapPolicyHash=createHash('sha256').update(JSON.stringify(swapPolicy)).digest('hex');
export function swapConsent(id) {
 const row=db.prepare('SELECT choice,version,policy_hash,created_at FROM shift_swap_consents WHERE user_id=? ORDER BY id DESC LIMIT 1').get(id);
 return {choice:row?.version===swapPolicy.version&&row.policy_hash===swapPolicyHash?row.choice:'unset',created_at:row?.created_at||null,previous:row?.choice||'unset'};
}
export function purgeSwaps(id) {
 db.prepare('DELETE FROM shift_swap_proposals WHERE proposer_id=?').run(id);
 db.prepare('DELETE FROM shift_swap_requests WHERE owner_id=?').run(id);
 // If a proposer was erased after agreement, close the orphaned request.
 db.prepare("UPDATE shift_swap_requests SET status='cancelled' WHERE status IN ('agreed','closed') AND NOT EXISTS (SELECT 1 FROM shift_swap_proposals p WHERE p.request_id=shift_swap_requests.id AND p.status IN ('agreed','approved','refused'))").run();
 db.prepare('DELETE FROM shift_swap_preferences WHERE user_id=?').run(id);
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
 if(!consents.length)return null;
 return {consents,preferences:db.prepare('SELECT matching,calendar_check FROM shift_swap_preferences WHERE user_id=?').get(id)||null,
 requests:db.prepare('SELECT id,offer_json,wanted_json,source_json,status,created_at FROM shift_swap_requests WHERE owner_id=?').all(id),
 proposals:db.prepare('SELECT id,request_id,offer_json,source_json,status,proposer_outcome,proposer_applied,created_at FROM shift_swap_proposals WHERE proposer_id=?').all(id),
 received:db.prepare('SELECT p.id,p.request_id,p.status,p.owner_outcome,p.owner_applied,p.created_at FROM shift_swap_proposals p JOIN shift_swap_requests r ON r.id=p.request_id WHERE r.owner_id=?').all(id),
 events:db.prepare('SELECT request_id,proposal_id,event_type,created_at FROM shift_swap_events WHERE actor_id=?').all(id)};
}

export function unlinkSwapCalendar(id){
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
