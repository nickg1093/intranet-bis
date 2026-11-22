import { Router } from 'express';
import db from '../config/database.js';
import { policies, policyHash, privacyState } from '../services/privacy.js';
const router = Router();
router.get('/', (req,res) => res.set('Cache-Control','no-store').json({ policies, state:privacyState(req.user.id), erasures:db.prepare('SELECT id,purpose,state,created_at,updated_at FROM privacy_erasure_jobs WHERE user_id=? ORDER BY id DESC LIMIT 20').all(req.user.id) }));
router.post('/', (req,res) => {
  const { purpose, choice, version } = req.body;
  if (!Object.hasOwn(policies,purpose) || !['accept','deny','revoke'].includes(choice) || version !== policies[purpose].version)
    return res.status(400).json({ error:'Scelta o versione non valida. Riapri Privacy.' });
  if (choice === 'deny' && privacyState(req.user.id)[purpose].choice === 'accept')
    return res.status(409).json({ error:'Per una funzione già attiva usa Revoca, leggendo prima gli effetti sui dati.' });
  if (purpose === 'discussion' && !['captain','inspector'].includes(req.user.professional_role)) return res.status(403).json({ error:'Discussioni non disponibili per questa qualifica.' });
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
    calendar:db.prepare('SELECT * FROM personal_shifts WHERE user_id=?').all(req.user.id),
    recurrence:db.prepare('SELECT * FROM shift_recurrence_rules WHERE user_id=?').all(req.user.id),
    messages:db.prepare('SELECT id,boat_id,body,created_at,reply_to,deleted_at FROM boat_chat_messages WHERE user_id=?').all(req.user.id),
    privacy:db.prepare('SELECT purpose,choice,version,policy_hash,policy_text,created_at FROM privacy_events WHERE user_id=? ORDER BY id').all(req.user.id)
  });
});
export default router;
