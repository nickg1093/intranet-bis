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
    if (choice === 'revoke') {
      if (purpose === 'calendar') {
        db.prepare('DELETE FROM shift_recurrence_rules WHERE user_id=?').run(req.user.id);
        db.prepare('DELETE FROM personal_shifts WHERE user_id=?').run(req.user.id);
      }
      if (purpose === 'discussion') {
        db.prepare("UPDATE boat_chat_messages SET body='', deleted_at=COALESCE(deleted_at,CURRENT_TIMESTAMP) WHERE user_id=?").run(req.user.id);
        db.prepare("UPDATE reports SET ambitos='Rimosso',descrizione_std='Contenuto rimosso',dettaglio='' WHERE user_id=?").run(req.user.id);
        db.prepare("UPDATE report_updates SET commento='' WHERE user_id=?").run(req.user.id);
        db.prepare("DELETE FROM user_notifications WHERE user_id=? AND event_type IN ('chat','reply')").run(req.user.id);
        db.prepare("UPDATE notification_preferences SET chat_scope='none',chat_replies=0 WHERE user_id=?").run(req.user.id);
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
    account:db.prepare('SELECT matricola,nome,cognome,email,professional_role FROM users WHERE id=?').get(req.user.id),
    reminders:db.prepare('SELECT notice_id,version FROM user_notice_preferences WHERE user_id=?').all(req.user.id),
    calendar:db.prepare('SELECT * FROM personal_shifts WHERE user_id=?').all(req.user.id),
    recurrence:db.prepare('SELECT * FROM shift_recurrence_rules WHERE user_id=?').all(req.user.id),
    messages:db.prepare('SELECT id,boat_id,body,created_at,reply_to,deleted_at FROM boat_chat_messages WHERE user_id=?').all(req.user.id),
    notification_preferences:db.prepare('SELECT chat_replies,chat_scope,machine_changes,admin_registrations FROM notification_preferences WHERE user_id=?').get(req.user.id)||null,
    notifications:db.prepare('SELECT id,boat_id,service_date,event_type,title,body,created_at,read_at FROM user_notifications WHERE user_id=? ORDER BY id DESC LIMIT 200').all(req.user.id),
    push_devices:db.prepare('SELECT created_at,last_seen_at FROM push_subscriptions WHERE user_id=?').all(req.user.id),
    privacy:db.prepare('SELECT purpose,choice,version,policy_hash,policy_text,created_at FROM privacy_events WHERE user_id=? ORDER BY id').all(req.user.id)
    ,notices:db.prepare(`SELECT hash,version,html FROM privacy_notice_documents WHERE hash IN (
      SELECT json_extract(policy_text,'$.notice_hash') FROM privacy_events WHERE user_id=?)`).all(req.user.id)
  });
});
export default router;
