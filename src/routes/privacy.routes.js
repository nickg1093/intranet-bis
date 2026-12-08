import { exportSwaps, unlinkSwapCalendar, swapPolicy, swapPolicyHash, swapPolicyDisplayText, swapPolicyMailNotice, swapConsent, recordSwapConsent, rosterPolicy, rosterPolicyHash, rosterConsent, recordRosterConsent, contactPolicy, contactPolicyHash, contactConsent, recordContactConsent } from '../services/shift-swaps-privacy.service.js';
import { operationScope, accessRevision, rosterChoice, setPrefs } from '../services/shift-swaps.service.js';
import { userPreferences } from '../services/user-preferences.js';
import { Router } from 'express';
import db from '../config/database.js';
import { policies, policyHash, privacyState } from '../services/privacy.js';
import {hasDocumentWriteMandate} from '../services/document-authorization.js';
import {hasRequestedDiscussion} from '../services/discussion-authorization.js';
import { legalNotice, legalNoticeHash, legalReferences } from '../services/legal-notice.js';
const router = Router();
// The central privacy screen is a second entry point to the existing consent
// records. No parallel consent rows in privacy_events and no new access grant.
const swapKeys=new Set(['shift_swaps','shift_swap_roster','shift_swap_contact']);
const swapPolicies={
 shift_swaps:{...swapPolicy,display_text:swapPolicyDisplayText,hash:swapPolicyHash,icon:'i-exchange',kind:'consent',notice_url:'/legal.html#shift_swaps',supplement:swapPolicyMailNotice.text},
 shift_swap_roster:{...rosterPolicy,title:'Condivisione dei turni con i colleghi',hash:rosterPolicyHash,icon:'i-calendar-grid',kind:'consent',notice_url:'/legal.html#shift_swap_roster',no_deny:true},
 shift_swap_contact:{...contactPolicy,title:'Reperibilità per proposte dirette',hash:contactPolicyHash,icon:'i-users',kind:'consent',notice_url:'/legal.html#shift_swap_contact',no_deny:true}
};
for(const policy of Object.values(swapPolicies))Object.assign(policy,{notice_hash:legalNoticeHash,notice_version:legalNotice.version,references:[legalReferences.gdpr,legalReferences.code,legalReferences.consent]});
function swapSnapshot(req){
 const id=req.user.id,eligible=['captain','sailor'].includes(req.user.professional_role),base=privacyState(id),board=swapConsent(id),roster=rosterConsent(id),contact=contactConsent(id),calendar=base.calendar.choice==='accept';
 const pref=db.prepare('SELECT matching,calendar_check FROM shift_swap_preferences WHERE user_id=?').get(id)||{};
 const available=eligible&&board.choice==='accept';
 const map=(s,enabled,reason)=>({choice:s.choice,created_at:s.created_at,previous_choice:s.previous,has_data:s.previous==='accept',available:enabled,reason:enabled?'':reason});
 return {account_id:id,state:{...base,crew_calendar:{...base.crew_calendar,available:eligible&&calendar,reason:eligible&&calendar?'':'Disponibile per marinai e comandanti con Calendario attivo.'},shift_swaps:map(board,eligible,'Riservato a comandanti e marinai approvati.'),shift_swap_roster:map(roster,available&&calendar,'Attiva prima Calendario personale e Cambio turno.'),shift_swap_contact:map(contact,available,'Attiva prima Cambio turno.')},
 swap_access:{account_scope:operationScope(id),access_revision:accessRevision(id,req.user.professional_role)},
 swap_preferences:{available,calendar,matching:!!pref.matching,calendar_check:!!pref.calendar_check}};
}
function checkSwapSnapshot(req,res){
 const current=swapSnapshot(req),expected=req.body.swap_access;
 if(!expected||expected.account_scope!==current.swap_access.account_scope||expected.access_revision!==current.swap_access.access_revision){res.status(409).json({error:'Account o autorizzazioni cambiati. Riapri Privacy prima di continuare.'});return null;}
 return current;
}
function saveSwapChoice(req,res){
 const {purpose,choice,version,policy_hash}=req.body,policy=swapPolicies[purpose],current=checkSwapSnapshot(req,res);
 if(!current)return;
 if(!['accept','deny','revoke'].includes(choice)||version!==policy.version||policy_hash!==policy.hash||(purpose==='shift_swap_roster'||purpose==='shift_swap_contact')&&choice==='deny')return res.status(400).json({error:'Scelta o versione non valida. Riapri Privacy.'});
 if(choice!=='revoke'&&!current.state[purpose].available)return res.status(403).json({error:current.state[purpose].reason});
 if(choice==='deny'&&current.state[purpose].previous_choice==='accept')return res.status(409).json({error:'Per disattivare una funzione già attiva usa Revoca.'});
 try{
  if(purpose==='shift_swaps'){if(!recordSwapConsent(req.user.id,choice,version,policy_hash))return res.status(400).json({error:'Scelta non valida. Rileggi l’informativa.'});}
  else if(purpose==='shift_swap_contact'){if(!recordContactConsent(req.user.id,choice,version,policy_hash))return res.status(400).json({error:'Scelta non valida. Rileggi l’informativa.'});}
  else if(choice==='revoke'){if(!recordRosterConsent(req.user.id,choice,version,policy_hash))return res.status(400).json({error:'Scelta non valida. Rileggi l’informativa.'});}
  else rosterChoice(req.user.id,{choice,version,hash:policy_hash});
  return res.json({success:true,...swapSnapshot(req)});
 }catch(e){if(e.swapStatus)return res.status(e.swapStatus).json({error:e.message});throw e;}
}
router.put('/swap-preferences',(req,res)=>{
 const current=checkSwapSnapshot(req,res);if(!current)return;
 if(!current.swap_preferences.available)return res.status(403).json({error:'Attiva prima Cambio turno.'});
 try{setPrefs(req.user.id,{matching:req.body.matching,calendar_check:req.body.calendar_check});res.json({success:true,...swapSnapshot(req)});}
 catch(e){if(e.swapStatus)return res.status(e.swapStatus).json({error:e.message});throw e;}
});
router.get('/notice', (_req,res) => res.set('Cache-Control','no-store, private').json({ ...legalNotice, hash:legalNoticeHash }));
router.get('/', (req,res) => res.set('Cache-Control','no-store').json({ policies:{...Object.fromEntries(Object.entries(policies).map(([key,value])=>[key,{...value,hash:policyHash(key)}])),...swapPolicies}, ...swapSnapshot(req), erasures:db.prepare('SELECT id,purpose,state,created_at,updated_at FROM privacy_erasure_jobs WHERE user_id=? ORDER BY id DESC LIMIT 20').all(req.user.id) }));
router.post('/', (req,res) => {
  const { purpose, choice, version, policy_hash } = req.body;
  if(swapKeys.has(purpose))return saveSwapChoice(req,res);
  if (!Object.hasOwn(policies,purpose) || !['accept','deny','revoke'].includes(choice) || version !== policies[purpose].version || policy_hash !== policyHash(purpose))
    return res.status(400).json({ error:'Scelta o versione non valida. Riapri Privacy.' });
  const current = privacyState(req.user.id)[purpose];
  if(purpose==='crew_calendar'){
    if(req.body.account_id!==req.user.id)return res.status(409).json({error:'Account cambiato. Riapri l’informativa.'});
    if(choice==='accept'&&(!['captain','sailor'].includes(req.user.professional_role)||privacyState(req.user.id).calendar.choice!=='accept'))return res.status(403).json({error:'Autorizzazione disponibile per marinai e comandanti con Calendario attivo.'});
  }
  if (policies[purpose].kind !== 'acknowledgement' && choice === 'deny' && (current.choice === 'accept' || current.previous_choice === 'accept' || current.has_data))
    return res.status(409).json({ error:'Per una funzione già attiva usa Revoca, leggendo prima gli effetti sui dati.' });
  // La perdita della qualifica non deve impedire la revoca dei propri dati.
  if (purpose === 'discussion' && choice !== 'revoke' && !hasRequestedDiscussion(req.user.id)) return res.status(403).json({ error:'Discussioni non autorizzate per questo account.' });
  if (purpose === 'administrative' && req.user.role !== 'admin' && choice!=='revoke' && !hasDocumentWriteMandate(req.user.id)) return res.status(403).json({ error:'Funzione riservata agli amministratori.' });
  db.transaction(() => {
    if (purpose==='administrative'&&choice==='revoke')db.prepare('DELETE FROM notification_admin_reads WHERE user_id=?').run(req.user.id);
    if (choice === 'revoke') {
      if (purpose === 'calendar') {
        unlinkSwapCalendar(req.user.id);
        if(privacyState(req.user.id).crew_calendar.choice==='accept')db.prepare('INSERT INTO privacy_events (user_id,purpose,choice,version,policy_hash,policy_text) VALUES (?,?,?,?,?,?)').run(req.user.id,'crew_calendar','revoke',policies.crew_calendar.version,policyHash('crew_calendar'),JSON.stringify(policies.crew_calendar));
        db.prepare('DELETE FROM shift_catalog_reports WHERE user_id=?').run(req.user.id);
        db.prepare('DELETE FROM shift_recurrence_rules WHERE user_id=?').run(req.user.id);
        db.prepare('DELETE FROM personal_shifts WHERE user_id=?').run(req.user.id);
        db.prepare('DELETE FROM user_shift_colors WHERE user_id=?').run(req.user.id);
      }
      if (purpose === 'discussion') {
        db.prepare('DELETE FROM user_discussion_reads WHERE user_id=?').run(req.user.id);
        db.prepare("UPDATE boat_chat_messages SET body='', deleted_at=COALESCE(deleted_at,CURRENT_TIMESTAMP) WHERE user_id=?").run(req.user.id);
        db.prepare("UPDATE reports SET ambitos='Rimosso',descrizione_std='Contenuto rimosso',dettaglio='' WHERE user_id=?").run(req.user.id);
        db.prepare("UPDATE report_updates SET commento='' WHERE user_id=?").run(req.user.id);
      }
      if(['calendar','discussion'].includes(purpose)) db.prepare('INSERT INTO privacy_erasure_jobs(user_id,purpose) VALUES(?,?)').run(req.user.id,purpose);
    }
    db.prepare('INSERT INTO privacy_events (user_id,purpose,choice,version,policy_hash,policy_text) VALUES (?,?,?,?,?,?)')
      .run(req.user.id,purpose,choice,version,policyHash(purpose),JSON.stringify(policies[purpose]));
  })();
  res.json({ success:true, ...swapSnapshot(req) });
});
router.get('/export', (req,res) => {
  res.set('Cache-Control','no-store').attachment('miei-dati.json').json({
    preferences:userPreferences(req.user.id),
    ...(exportSwaps(req.user.id) ? {shift_swaps:exportSwaps(req.user.id)} : {}),
    account:db.prepare('SELECT matricola,nome,cognome,email,professional_role FROM users WHERE id=?').get(req.user.id),
    security_assistance:db.prepare('SELECT purpose,created_at,expires_at,completed_at FROM assisted_otp_audit WHERE target_matricola=(SELECT matricola FROM users WHERE id=?) ORDER BY id').all(req.user.id),
    security_assistance_actions:db.prepare('SELECT purpose,created_at,expires_at,completed_at FROM assisted_otp_audit WHERE actor_id=? ORDER BY id').all(req.user.id),
    assignment_history:db.prepare('SELECT service_date,machine_code,old_boat_id,new_boat_id,source,created_at FROM machine_assignment_events WHERE changed_by=? ORDER BY id').all(req.user.id),
    reminders:db.prepare('SELECT notice_id,version FROM user_notice_preferences WHERE user_id=?').all(req.user.id),
    notification_notice_reads:db.prepare('SELECT notice_id,read_at FROM notification_notice_reads WHERE user_id=?').all(req.user.id),
    notification_notice_presentations:db.prepare('SELECT notice_id,shown_at FROM notification_notice_presentations WHERE user_id=?').all(req.user.id),
    notification_admin_reads:db.prepare('SELECT item_key,read_at FROM notification_admin_reads WHERE user_id=?').all(req.user.id),
    discussion_reads:db.prepare('SELECT boat_id,last_read_id FROM user_discussion_reads WHERE user_id=?').all(req.user.id),
    catalog_reports:db.prepare('SELECT id,payload_json,status,created_at,reviewed_at FROM shift_catalog_reports WHERE user_id=?').all(req.user.id),
    calendar:db.prepare('SELECT * FROM personal_shifts WHERE user_id=?').all(req.user.id),
    recurrence:db.prepare('SELECT * FROM shift_recurrence_rules WHERE user_id=?').all(req.user.id),
    recurrence_exceptions:db.prepare(`SELECT e.series_id,e.shift_date FROM shift_recurrence_exceptions e
      JOIN shift_recurrence_rules r USING(series_id) WHERE r.user_id=? ORDER BY e.series_id,e.shift_date`).all(req.user.id),
    messages:db.prepare('SELECT id,boat_id,body,created_at,reply_to,deleted_at FROM boat_chat_messages WHERE user_id=?').all(req.user.id),
    privacy:db.prepare('SELECT purpose,choice,version,policy_hash,policy_text,created_at FROM privacy_events WHERE user_id=? ORDER BY id').all(req.user.id)
    ,notices:db.prepare(`SELECT hash,version,html FROM privacy_notice_documents WHERE hash IN (
      SELECT json_extract(policy_text,'$.notice_hash') FROM privacy_events WHERE user_id=?)`).all(req.user.id)
  });
});
export default router;
