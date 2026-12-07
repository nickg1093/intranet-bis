import { Router } from 'express';
import db from '../config/database.js';
import {authorization,requireCapability} from '../services/authorization-runtime.js';

const router = Router();

// Le preferenze sono legate all'account, non al dispositivo o al browser.
router.get('/', requireCapability('favorites.read'), (req, res) => {
  const items = db.prepare('SELECT boat_id, created_at FROM boat_favorites WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id);
  res.json(items.filter(item=>authorization.decide(req.user.id,'fleet.list',String(item.boat_id)).effective));
});

router.put('/:boatId', requireCapability('favorites.write'), (req, res) => {
  const boatId = Number(req.params.boatId);
  if (!Number.isSafeInteger(boatId) || boatId < 1) return res.status(400).json({ error: 'Imbarcazione non valida.' });
  const boat = db.prepare('SELECT id FROM boats WHERE id = ?').get(boatId);
  if (!boat) return res.status(404).json({ error: 'Imbarcazione non trovata.' });
  if(!authorization.decide(req.user.id,'fleet.list',String(boatId)).effective)return res.status(403).json({error:'Imbarcazione non autorizzata.',code:'CAPABILITY_DENIED'});
  db.prepare('INSERT OR IGNORE INTO boat_favorites (user_id, boat_id) VALUES (?, ?)').run(req.user.id, boatId);
  res.status(204).end();
});

router.delete('/:boatId', requireCapability('favorites.write'), (req, res) => {
  const boatId = Number(req.params.boatId);
  if (!Number.isSafeInteger(boatId) || boatId < 1) return res.status(400).json({ error: 'Imbarcazione non valida.' });
  db.prepare('DELETE FROM boat_favorites WHERE user_id = ? AND boat_id = ?').run(req.user.id, boatId);
  res.status(204).end();
});

export default router;
