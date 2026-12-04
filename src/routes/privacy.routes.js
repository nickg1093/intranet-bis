import { exportSwaps, unlinkSwapCalendar } from '../services/shift-swaps-privacy.service.js';
import { userPreferences } from '../services/user-preferences.js';
import { Router } from 'express';
import db from '../config/database.js';
import { policies, policyHash, privacyState } from '../services/privacy.js';
import { legalNotice, legalNoticeHash } from '../services/legal-notice.js';
const router = Router();
router.get('/notice', (_req,res) => res.set('Cache-Control','no-store, private').json({ ...legalNotice, hash:legalNoticeHash }));
router.get('/', (req,res) => res.set('Cache-Control','no-store').json({ policies:Object.fromEntries(Object.entries(policies).map(([key,value])=>[key,{...value,hash:policyHash(key)}])), state:privacyState(req.user.id), erasures:db.prepare('SELECT id,purpose,state,created_at,updated_at FROM privacy_erasure_jobs WHERE user_id=? ORDER BY id DESC LIMIT 20').all(req.user.id) }));
router.post('/', (req,res) => {
  const { purpose, choice, version, policy_hash } = req.body;
  if (!Object.hasOwn(policies,purpose) || !['accept','deny','revoke'].includes(choice) || version !== policies[purpose].version || policy_hash !== policyHash(purpose))
    return res.status(400).json({ error:'Scelta o versione non valida. Riapri Privacy.' });
  const current = privacyState(req.user.id)[purpose];
  if (policies[purpose].kind !== 'acknowledgement' && choice === 'deny' && (current.choice === 'accept' || current.previous_choice === 'accept' || current.has_data))
    return res.status(409).json({ error:'Per una funzione già attiva usa Revoca, leggendo prima gli effetti sui dati.' });
  // La perdita della qualifica non deve impedire la revoca dei propri dati.
  if (purpose === 'discussion' && choice !== 'revoke' && !['captain','inspector'].includes(req.user.professional_role)) return res.status(403).json({ error:'Discussioni non disponibili per questa qualifica.' });
  if (purpose === 'administrative' && req.user.role !== 'admin') return res.status(403).json({ error:'Funzione riservata agli amministratori.' });
  db.transaction(() => {
    if (purpose==='administrative'&&choice==='revoke')db.prepare('DELETE FROM notification_admin_reads WHERE user_id=?').run(req.user.id);
    if (choice === 'revoke') {
      if (purpose === 'calendar') {
        unlinkSwapCalendar(req.user.id);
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
  res.json({ success:true, state:privacyState(req.user.id) });
});
router.get('/export', (req,res) => {
  res.set('Cache-Control','no-store').attachment('miei-dati.json').json({
    preferences:userPreferences(req.user.id),
    ...(exportSwaps(req.user.id) ? {shift_swaps:exportSwaps(req.user.id)} : {}),
    account:db.prepare('SELECT matricola,nome,cognome,email,professional_role FROM users WHERE id=?').get(req.user.id),
    assignment_history:db.prepare('SELECT service_date,machine_code,old_boat_id,new_boat_id,source,created_at FROM machine_assignment_events WHERE changed_by=? ORDER BY id').all(req.user.id),
    reminders:db.prepare('SELECT notice_id,version FROM user_notice_preferences WHERE user_id=?').all(req.user.id),
    notification_notice_reads:db.prepare('SELECT notice_id,read_at FROM notification_notice_reads WHERE user_id=?').all(req.user.id),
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
