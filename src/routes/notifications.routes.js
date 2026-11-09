import { Router } from 'express';
import db from '../config/database.js';

const router = Router();

router.get('/', (req, res) => {
  const items = db.prepare(`
    SELECT id, report_id, event_type, title, body, read_at, created_at
    FROM user_notifications WHERE user_id = ?
    ORDER BY created_at DESC, id DESC LIMIT 50
  `).all(req.user.id);
  const unread = db.prepare('SELECT COUNT(*) AS count FROM user_notifications WHERE user_id = ? AND read_at IS NULL')
    .get(req.user.id).count;
  res.json({ items, unread });
});

router.post('/read-all', (req, res) => {
  db.prepare('UPDATE user_notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL')
    .run(req.user.id);
  res.json({ success: true });
});

router.post('/:id/read', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Notifica non valida.' });
  db.prepare('UPDATE user_notifications SET read_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
    .run(id, req.user.id);
  res.json({ success: true });
});

export default router;
