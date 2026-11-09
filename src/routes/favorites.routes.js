import { Router } from 'express';
import db from '../config/database.js';

const router = Router();

// Le preferenze sono legate all'account, non al dispositivo o al browser.
router.get('/', (req, res) => {
  const items = db.prepare('SELECT boat_id, created_at FROM boat_favorites WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id);
  res.json(items);
});

router.put('/:boatId', (req, res) => {
  const boatId = Number(req.params.boatId);
  if (!Number.isSafeInteger(boatId) || boatId < 1) return res.status(400).json({ error: 'Imbarcazione non valida.' });
  const boat = db.prepare('SELECT id FROM boats WHERE id = ?').get(boatId);
  if (!boat) return res.status(404).json({ error: 'Imbarcazione non trovata.' });
  db.prepare('INSERT OR IGNORE INTO boat_favorites (user_id, boat_id) VALUES (?, ?)').run(req.user.id, boatId);
  res.status(204).end();
});

router.delete('/:boatId', (req, res) => {
  const boatId = Number(req.params.boatId);
  if (!Number.isSafeInteger(boatId) || boatId < 1) return res.status(400).json({ error: 'Imbarcazione non valida.' });
  db.prepare('DELETE FROM boat_favorites WHERE user_id = ? AND boat_id = ?').run(req.user.id, boatId);
  res.status(204).end();
});

export default router;
