import { Router } from 'express';
import db from '../config/database.js';
import jwt from 'jsonwebtoken';
import { createHmac } from 'node:crypto';
import { getJwtSecret } from '../config/security.js';

const router = Router();

// La qualifica, non il livello amministrativo, governa l'accesso ai messaggi.
router.use((req, res, next) => {
  if (!['captain', 'inspector'].includes(req.user.professional_role))
    return res.status(403).json({ error: 'Messaggi delle imbarcazioni riservati a comandanti e ispettori.' });
  next();
});

const fields = `m.id, m.boat_id, b.nome AS boat_name, m.body, m.created_at, m.edited_at,
  u.nome || ' ' || u.cognome AS author, u.professional_role AS qualification`;
const joins = 'FROM boat_chat_messages m JOIN boats b ON b.id = m.boat_id JOIN users u ON u.id = m.user_id';

router.get('/watermark', (req, res) => {
  const user = db.prepare('SELECT id, nome, cognome, email FROM users WHERE id = ?').get(req.user.id);
  const issued = new Date(Math.floor(Date.now() / 3600000) * 3600000).toISOString();
  const code = createHmac('sha256', getJwtSecret()).update(`${user.id}:${issued}:${req.cookies.auth_token}`).digest('hex').slice(0, 16);
  const token = jwt.sign({ sub: String(user.id), code, issued }, getJwtSecret(), { algorithm: 'HS256', issuer: 'intranet-watermark', noTimestamp: true });
  res.set('Cache-Control', 'no-store, private').json({ nome: user.nome, cognome: user.cognome, email: user.email, code, issued, token });
});

router.post('/watermark/verify', (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Solo amministratori.' });
  if (typeof req.body.token !== 'string' || req.body.token.length > 2048) return res.status(400).json({ error: 'Token non valido.' });
  try {
    const payload = jwt.verify(req.body.token, getJwtSecret(), { algorithms: ['HS256'], issuer: 'intranet-watermark' });
    res.json({ user_id: payload.sub, code: payload.code, issued: payload.issued });
  } catch { res.status(400).json({ error: 'Firma non valida.' }); }
});

router.get('/summary', (req, res) => {
  const total = db.prepare('SELECT COUNT(*) AS n FROM boat_chat_messages WHERE deleted_at IS NULL').get().n;
  const latest = db.prepare(`SELECT b.nome AS boat_name, m.created_at ${joins} WHERE m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 1`).get() || null;
  res.set('Cache-Control', 'private, no-store').json({ total, latest });
});

router.get('/messages', (req, res) => {
  const boatId = req.query.boat_id == null || req.query.boat_id === '' ? null : Number(req.query.boat_id);
  const before = req.query.before == null || req.query.before === '' ? null : Number(req.query.before);
  if ((boatId != null && (!Number.isSafeInteger(boatId) || boatId < 1)) ||
      (before != null && (!Number.isSafeInteger(before) || before < 1)))
    return res.status(400).json({ error: 'Filtro messaggi non valido.' });
  const where = ['m.deleted_at IS NULL'];
  const values = [];
  if (boatId != null) { where.push('m.boat_id = ?'); values.push(boatId); }
  if (before != null) { where.push('m.id < ?'); values.push(before); }
  const items = db.prepare(`SELECT ${fields} ${joins} WHERE ${where.join(' AND ')} ORDER BY m.id DESC LIMIT 40`).all(...values);
  res.set('Cache-Control', 'private, no-store').json({ items, nextBefore: items.length === 40 ? items.at(-1).id : null });
});

router.post('/messages', (req, res) => {
  const boatId = Number(req.body.boat_id);
  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  if (!Number.isSafeInteger(boatId) || boatId < 1 || body.length < 2 || body.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body))
    return res.status(400).json({ error: 'Seleziona un’imbarcazione e scrivi un messaggio da 2 a 2000 caratteri.' });
  if (!db.prepare('SELECT 1 FROM boats WHERE id = ?').get(boatId)) return res.status(404).json({ error: 'Imbarcazione non trovata.' });
  const result = db.prepare('INSERT INTO boat_chat_messages (boat_id, user_id, body) VALUES (?, ?, ?)').run(boatId, req.user.id, body);
  res.status(201).json({ id: result.lastInsertRowid, message: 'Messaggio pubblicato.' });
});

// Rimozione solo amministrativa, con tombstone: resta la traccia tecnica per audit.
router.delete('/messages/:id', (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Operazione riservata agli amministratori.' });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Messaggio non valido.' });
  const result = db.prepare('UPDATE boat_chat_messages SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL').run(id);
  if (!result.changes) return res.status(404).json({ error: 'Messaggio non trovato.' });
  res.json({ success: true });
});

export default router;
