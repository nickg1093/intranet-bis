import { Router } from 'express';
import db from '../config/database.js';
import jwt from 'jsonwebtoken';
import { createHmac, createHash } from 'node:crypto';
import { getJwtSecret } from '../config/security.js';
import { requirePrivacy } from '../services/privacy.js';
import {authorization} from '../services/authorization-runtime.js';
import {hasRequestedDiscussion,canDiscussBoat,discussionMessagePage,authorizedDiscussionMessage,discussionTotals,publicationAudience,discussionAccess} from '../services/discussion-authorization.js';
import {expireDiscussionMessages,discussionNotificationSummary} from '../services/discussion-notification-summary.js';

const router = Router();

// L'accesso alla funzione è una decisione persistente. Il pubblico del singolo
// messaggio viene controllato separatamente nella proiezione.
const deny=res=>res.status(403).json({error:'Discussione non autorizzata.',code:'CAPABILITY_DENIED'});
router.get('/access',(req,res)=>res.json(discussionAccess(req.user.id)));
router.use((req,res,next)=>hasRequestedDiscussion(req.user.id)?next():deny(res));
router.use(requirePrivacy('discussion'));

// Una risposta rinnova l'intera catena, non soltanto il singolo messaggio.
// I record minimi restano come riferimenti; il contenuto scaduto viene svuotato.
router.use((req, res, next) => {
  expireDiscussionMessages();
  next();
});

router.get('/watermark', (req, res) => {
  if(!authorization.decide(req.user.id,'discussion.watermark').effective)return deny(res);
  const user = db.prepare('SELECT id, nome, cognome, email, matricola FROM users WHERE id = ?').get(req.user.id);
  const issued = new Date(Math.floor(Date.now() / 3600000) * 3600000).toISOString();
  const code = createHmac('sha256', getJwtSecret()).update(`${user.id}:${issued}:${req.cookies.auth_token}`).digest('hex').slice(0, 16);
  const token = jwt.sign({ sub: String(user.id), code, issued }, getJwtSecret(), { algorithm: 'HS256', issuer: 'intranet-watermark', noTimestamp: true });
  res.set('Cache-Control', 'no-store, private').json({ nome: user.nome, cognome: user.cognome, email: user.email, matricola: user.matricola, code, issued, token });
});

router.post('/watermark/verify', (req, res) => {
  if(!authorization.decide(req.user.id,'discussion.verify_watermark').effective)return deny(res);
  if (typeof req.body.token !== 'string' || req.body.token.length > 2048) return res.status(400).json({ error: 'Token non valido.' });
  try {
    const payload = jwt.verify(req.body.token, getJwtSecret(), { algorithms: ['HS256'], issuer: 'intranet-watermark' });
    res.json({ user_id: payload.sub, code: payload.code, issued: payload.issued });
  } catch { res.status(400).json({ error: 'Firma non valida.' }); }
});

router.get('/summary', (req, res) => {
  res.set('Cache-Control', 'private, no-store').json(discussionTotals(req.user.id));
});

router.get('/messages', (req, res) => {
  const boatId = req.query.boat_id == null || req.query.boat_id === '' ? null : Number(req.query.boat_id);
  const before = req.query.before == null || req.query.before === '' ? null : Number(req.query.before);
  if ((boatId != null && (!Number.isSafeInteger(boatId) || boatId < 1)) ||
      (before != null && (!Number.isSafeInteger(before) || before < 1)))
    return res.status(400).json({ error: 'Filtro messaggi non valido.' });
  const q=String(req.query.q||'').trim();
  if(q.length>100)return res.status(400).json({error:'Ricerca troppo lunga.'});
  if(boatId!==null&&!canDiscussBoat(req.user.id,'read',boatId))return deny(res);
  if(before!==null&&boatId!==null&&!canDiscussBoat(req.user.id,'history',boatId))return deny(res);
  res.set('Cache-Control','private, no-store').json(discussionMessagePage(req.user.id,{boatId,before,q}));
});

router.get('/boats', (req, res) => {
  // Solo badge interni: identifica l'ultimo messaggio scritto da un collega.
  const items=discussionNotificationSummary(req.user.id);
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
      !authorizedDiscussionMessage(req.user.id,messageId,boatId))
    return res.status(400).json({ error: 'Messaggio non valido per questa discussione.' });
  if(!canDiscussBoat(req.user.id,'mark_read',boatId))return deny(res);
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
  if(!canDiscussBoat(req.user.id,reply===null?'publish':'reply',boatId))return deny(res);
  const parent=reply===null?null:authorizedDiscussionMessage(req.user.id,reply,boatId);
  if(reply!==null&&(!parent||parent.deleted_at))return res.status(400).json({error:'Il messaggio di risposta non appartiene a questa discussione o non è disponibile.'});
  const audience=publicationAudience(parent);
  if(audience==='[]')return res.status(403).json({error:'Il pubblico della risposta non è autorizzato dall’informativa vigente.'});
  const result=db.prepare('INSERT INTO boat_chat_messages (boat_id,user_id,body,reply_to,audience_json) VALUES (?,?,?,?,?)').run(boatId,req.user.id,body,reply,audience);
  res.status(201).json({ id: result.lastInsertRowid, message: 'Messaggio pubblicato.' });
});

// Rimozione solo amministrativa, con tombstone: resta la traccia tecnica per audit.
router.delete('/messages/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Messaggio non valido.' });
  const record=authorizedDiscussionMessage(req.user.id,id);
  if(!record||!canDiscussBoat(req.user.id,'moderate',record.boat_id))return deny(res);
  const result = db.prepare('UPDATE boat_chat_messages SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL').run(id);
  if (!result.changes) return res.status(404).json({ error: 'Messaggio non trovato.' });
  res.json({ success: true });
});

export default router;
