import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import db from '../config/database.js';
import { requireAdmin } from '../middleware/auth.js';

const router = Router();
router.use(requireAdmin);

router.get('/users', (req, res) => {
  res.json(db.prepare('SELECT id, matricola, nome, cognome, email, role, professional_role, group_name, active, created_at FROM users ORDER BY cognome, nome').all());
});

router.patch('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT id, role, professional_role FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Account non trovato.' });
  const role = req.body.role ?? user.role;
  const professionalRole = req.body.professional_role ?? user.professional_role;
  const group = req.body.group_name;
  if (!['admin', 'member'].includes(role) || !['captain', 'sailor', 'inspector'].includes(professionalRole) || (group != null && (typeof group !== 'string' || group.trim().length < 2 || group.trim().length > 50))) {
    return res.status(400).json({ error: 'Ruolo o gruppo non valido.' });
  }
  if (id === req.user.id && role !== 'admin') return res.status(400).json({ error: 'Non puoi revocare il tuo ruolo amministratore.' });
  db.prepare('UPDATE users SET role = ?, professional_role = ?, group_name = COALESCE(?, group_name) WHERE id = ?').run(role, professionalRole, group?.trim() ?? null, id);
  res.json({ success: true });
});

router.post('/users/:id/reset', (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Non puoi disattivare il tuo account.' });
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Account non trovato.' });
  // Le segnalazioni restano attribuite al medesimo ID per conservare la traccia.
  db.prepare("UPDATE users SET active = 0, verified = 0, role = 'member', password_hash = ? WHERE id = ?")
    .run(bcrypt.hashSync(randomBytes(32).toString('hex'), 12), id);
  res.json({ success: true, message: 'Account disattivato. Può registrarsi di nuovo con la stessa matricola ed email.' });
});

router.delete('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Non puoi eliminare il tuo account.' });
  const user = db.prepare('SELECT id, email FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Account non trovato.' });
  const history = db.prepare('SELECT (SELECT COUNT(*) FROM reports WHERE user_id = ?) + (SELECT COUNT(*) FROM report_updates WHERE user_id = ?) + (SELECT COUNT(*) FROM machine_boats WHERE updated_by = ?) AS n').get(id, id, id).n;
  if (history) return res.status(409).json({ error: 'L’account ha una cronologia di segnalazioni o assegnazioni. Usa il reset per conservare la tracciabilità.' });
  db.transaction(() => {
    db.prepare('DELETE FROM otps WHERE email = ?').run(user.email);
    db.prepare('DELETE FROM user_notifications WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM boat_favorites WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  })();
  res.json({ success: true });
});

export default router;
