import { Router } from 'express';
import db from '../config/database.js';
import jwt from 'jsonwebtoken';
import { createHmac, createHash } from 'node:crypto';
import { getJwtSecret } from '../config/security.js';
import { requirePrivacy } from '../services/privacy.js';

const router = Router();
let cleanedAt = 0;

// La qualifica, non il livello amministrativo, governa l'accesso ai messaggi.
router.use((req, res, next) => {
  if (!['captain', 'inspector'].includes(req.user.professional_role))
    return res.status(403).json({ error: 'Messaggi delle imbarcazioni riservati a comandanti e ispettori.' });
  next();
});
router.use(requirePrivacy('discussion'));

// Una risposta rinnova l'intera catena, non soltanto il singolo messaggio.
// I record minimi restano come riferimenti; il contenuto scaduto viene svuotato.
router.use((req, res, next) => {
  if (Date.now() - cleanedAt > 3600000) {
    db.prepare(`WITH RECURSIVE chain(id, root_id) AS (
      SELECT id, id FROM boat_chat_messages WHERE reply_to IS NULL
      UNION ALL SELECT m.id, c.root_id FROM boat_chat_messages m JOIN chain c ON m.reply_to=c.id
    ), expired AS (
      SELECT c.root_id FROM chain c JOIN boat_chat_messages m ON m.id=c.id
      GROUP BY c.root_id HAVING MAX(m.created_at) < datetime('now','-30 days')
    ) UPDATE boat_chat_messages SET body='', deleted_at=COALESCE(deleted_at,CURRENT_TIMESTAMP)
      WHERE id IN (SELECT id FROM chain WHERE root_id IN (SELECT root_id FROM expired)) AND body<>''`).run();
    cleanedAt = Date.now();
  }
  next();
});

const fields = `m.id, m.boat_id, b.nome AS boat_name, m.body, m.created_at, m.edited_at,
  m.user_id, m.reply_to, (SELECT substr(p.body,1,180) FROM boat_chat_messages p WHERE p.id=m.reply_to AND p.deleted_at IS NULL) AS reply_preview,
  u.nome || ' ' || u.cognome AS author, u.professional_role AS qualification`;
const joins = 'FROM boat_chat_messages m JOIN boats b ON b.id = m.boat_id JOIN users u ON u.id = m.user_id';

router.get('/watermark', (req, res) => {
  const user = db.prepare('SELECT id, nome, cognome, email, matricola FROM users WHERE id = ?').get(req.user.id);
  const issued = new Date(Math.floor(Date.now() / 3600000) * 3600000).toISOString();
  const code = createHmac('sha256', getJwtSecret()).update(`${user.id}:${issued}:${req.cookies.auth_token}`).digest('hex').slice(0, 16);
  const token = jwt.sign({ sub: String(user.id), code, issued }, getJwtSecret(), { algorithm: 'HS256', issuer: 'intranet-watermark', noTimestamp: true });
  res.set('Cache-Control', 'no-store, private').json({ nome: user.nome, cognome: user.cognome, email: user.email, matricola: user.matricola, code, issued, token });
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
  const where = ["(m.deleted_at IS NULL OR (m.body <> '' AND EXISTS (SELECT 1 FROM boat_chat_messages child WHERE child.reply_to=m.id AND child.deleted_at IS NULL)))"];
  const values = [];
  if (boatId != null) { where.push('m.boat_id = ?'); values.push(boatId); }
  if (before != null) { where.push('m.id < ?'); values.push(before); }
  const items = db.prepare(`SELECT ${fields}, m.deleted_at ${joins} WHERE ${where.join(' AND ')} ORDER BY m.id DESC LIMIT 40`).all(...values);
  for (const item of items) if (item.deleted_at) item.body = 'Messaggio rimosso';
  res.set('Cache-Control', 'private, no-store').json({ items, nextBefore: items.length === 40 ? items.at(-1).id : null });
});

router.get('/boats', (req, res) => {
  // Solo badge interni: identifica l'ultimo messaggio scritto da un collega.
  const items=db.prepare(`SELECT b.id, b.nome,
    MAX(m.id) AS latest_id, MAX(CASE WHEN m.user_id <> ? THEN m.id END) AS latest_other_id,
    MAX(m.created_at) AS latest_at, COUNT(m.id) AS message_count,
    COALESCE(r.last_read_id, 0) AS last_read_id
    FROM boats b LEFT JOIN boat_chat_messages m ON m.boat_id=b.id AND m.deleted_at IS NULL
    LEFT JOIN user_discussion_reads r ON r.boat_id=b.id AND r.user_id=?
    GROUP BY b.id ORDER BY COUNT(m.id) DESC, b.nome COLLATE NOCASE, b.id`).all(req.user.id, req.user.id);
  const tag='"'+createHash('sha256').update(String(req.user.id)+JSON.stringify(items)).digest('base64url')+'"';
  res.set({'Cache-Control':'no-store, private',ETag:tag,Vary:'Cookie'});
  // La cache rimane soltanto in RAM nel client: nessun contenuto privato in SW.
  if(req.get('If-None-Match')===tag)return res.status(304).end();
  res.json(items);
});

router.put('/boats/:id/read', (req, res) => {
  const boatId = Number(req.params.id);
  const { last_read_id: messageId, account_id:expected } = req.body;
  if(expected!==undefined&&expected!==req.user.id)return res.status(409).json({error:'Account cambiato.'});
  if (!Number.isSafeInteger(boatId) || boatId < 1 || !Number.isSafeInteger(messageId) || messageId < 1 ||
      !db.prepare('SELECT 1 FROM boat_chat_messages WHERE id=? AND boat_id=?').get(messageId, boatId))
    return res.status(400).json({ error: 'Messaggio non valido per questa discussione.' });
  db.prepare(`INSERT INTO user_discussion_reads(user_id,boat_id,last_read_id) VALUES(?,?,?)
    ON CONFLICT(user_id,boat_id) DO UPDATE SET last_read_id=excluded.last_read_id
    WHERE excluded.last_read_id>user_discussion_reads.last_read_id`).run(req.user.id, boatId, messageId);
  res.set('Cache-Control', 'private, no-store').json(db.prepare(
    'SELECT last_read_id FROM user_discussion_reads WHERE user_id=? AND boat_id=?').get(req.user.id, boatId));
});

router.post('/messages', (req, res) => {
  const boatId = Number(req.body.boat_id);
  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  if (!Number.isSafeInteger(boatId) || boatId < 1 || body.length < 2 || body.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body))
    return res.status(400).json({ error: 'Seleziona un’imbarcazione e scrivi un messaggio da 2 a 2000 caratteri.' });
  if (!db.prepare('SELECT 1 FROM boats WHERE id = ?').get(boatId)) return res.status(404).json({ error: 'Imbarcazione non trovata.' });
  const reply = req.body.reply_to == null ? null : Number(req.body.reply_to);
  if (reply != null && (!Number.isSafeInteger(reply) || !db.prepare('SELECT 1 FROM boat_chat_messages WHERE id=? AND boat_id=? AND deleted_at IS NULL').get(reply, boatId)))
    return res.status(400).json({ error: 'Il messaggio di risposta non appartiene a questa discussione o non è disponibile.' });
  const result = db.prepare('INSERT INTO boat_chat_messages (boat_id, user_id, body, reply_to) VALUES (?, ?, ?, ?)').run(boatId, req.user.id, body, reply);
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
