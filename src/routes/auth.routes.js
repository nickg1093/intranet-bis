import {authorization} from '../services/authorization-runtime.js';
import {RULES} from '../services/authorization-catalog.js';
import {discussionAccess} from '../services/discussion-authorization.js';
import { Router } from 'express';
import { accountTheme } from '../services/shift-swaps.service.js';
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../config/database.js';
import {recordRegistration,recordDelivery,registrationEmailForReference,finishRegistration} from '../services/registration-attempts.js';
import { createOtpReference,checkOtp,completeAssistedOtp } from '../services/assisted-otp.js';
import { sendOTP } from '../services/service.js';
import { requireAuth } from '../middleware/auth.js';
import { getJwtSecret } from '../config/security.js';
import { persistPendingWrites } from '../config/database.js';
import { validateRegistration } from '../services/registration-validation.js';
import { passwordPolicyError } from '../services/password-policy.js';

import { reminderPreferences, saveReminderPreference } from '../services/reminder-preferences.js';
const router = Router();
// Preferenze personali, comprese nel backup cifrato; mai usate come consensi.
router.get('/reminders', requireAuth, (req,res) => res.set('Cache-Control','no-store').json(reminderPreferences(req.user.id)));
router.put('/reminders', requireAuth, (req,res) => {
  const { id, version, hidden } = req.body;
  if (!saveReminderPreference(req.user.id,id,version,hidden)) return res.status(400).json({error:'Promemoria non valido. Riapri la pagina.'});
  res.json(reminderPreferences(req.user.id));
});
router.delete('/reminders', requireAuth, (req,res) => {
  db.prepare('DELETE FROM user_notice_preferences WHERE user_id=?').run(req.user.id);
  res.json(reminderPreferences(req.user.id));
});

function issueSession(res, user) {
  const token = jwt.sign(
    { id: user.id, matricola: user.matricola, nome: user.nome, cognome: user.cognome, email: user.email, session_version: user.session_version??0 },
    getJwtSecret(), { expiresIn: '12h' }
  );
  res.cookie('auth_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 12 * 3600 * 1000
  });
}

router.post('/register', async (req, res) => {
  if (req.body.privacy_ack !== true) return res.status(400).json({ error: 'Leggi l’informativa privacy e conferma di averla ricevuta.' });
  const validation = validateRegistration(req.body);
  if (validation.error) return res.status(400).json({ error: validation.error, field: validation.field });
  const { matricola, nome, cognome, email, password } = validation.values;

  const existing = db.prepare('SELECT * FROM users WHERE matricola = ? COLLATE NOCASE OR email = ? COLLATE NOCASE').get(matricola, email);
  if (existing && (existing.active !== 0 || existing.matricola.toUpperCase() !== matricola || existing.email.toLowerCase() !== email)) {
    return res.status(400).json({ error: 'Matricola o Email già registrate nel sistema.' });
  }
  if (existing && (existing.nome.toLocaleLowerCase('it') !== nome.trim().toLocaleLowerCase('it') ||
      existing.cognome.toLocaleLowerCase('it') !== cognome.trim().toLocaleLowerCase('it'))) {
    return res.status(400).json({ error: 'I dati anagrafici devono corrispondere all’account disattivato. Contatta un amministratore.' });
  }

  const code = randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  const passwordHash = await bcrypt.hash(password, 10);
  const payload = JSON.stringify({ matricola, nome: nome.trim(), cognome: cognome.trim(), email, passwordHash });

  const {reference,otpId}=db.transaction(()=>{
    db.prepare('DELETE FROM otps WHERE email = ? AND type = ?').run(email, 'REGISTER');
    const result=db.prepare('INSERT INTO otps (email, code, type, payload, expires_at) VALUES (?, ?, ?, ?, ?)').run(email,code,'REGISTER',payload,expiresAt);
    const otpId=result.lastInsertRowid;
    recordRegistration(db,otpId,{matricola,nome,cognome,email});
    return {reference:createOtpReference(db,otpId),otpId};
  })();

  // Conferma la persistenza cifrata prima di inviare il codice: ogni OTP ricevuto deve essere verificabile dopo un riavvio.
  try {
    await persistPendingWrites();
  } catch (err) {
    console.error('Persistenza OTP registrazione non riuscita:', err.message);
    return res.status(503).json({ error: 'Archivio temporaneamente non disponibile. Riprova più tardi.' });
  }

  const delivered=await sendOTP(email,code,'REGISTER');
  recordDelivery(db,otpId,code,delivered);
  res.json({delivered,reference,message:delivered?'Codice OTP di verifica inviato alla mail indicata.':'Invio email non confermato. Se il codice non arriva, contatta un amministratore e comunica il riferimento.'});
});

router.post('/verify-otp', (req, res) => {
  const email = req.body.reference!==undefined ? registrationEmailForReference(db,req.body.reference) : typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const code = typeof req.body.code === 'string' ? req.body.code.trim() : '';
  if (!/^\d{6}$/.test(code) || !email) return res.status(400).json({ error: 'Codice o richiesta non validi o scaduti. Ripeti la registrazione se necessario.' });

  const otpRecord = checkOtp(db,email,'REGISTER',code);
  if (!otpRecord) {
    return res.status(400).json({ error: 'Codice OTP errato o scaduto.' });
  }

  if (new Date(otpRecord.expires_at) < new Date()) {
    return res.status(400).json({ error: 'Codice OTP scaduto. Ripetere la registrazione.' });
  }

  const { matricola, nome, cognome, passwordHash } = JSON.parse(otpRecord.payload);

  const complete = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM users WHERE matricola = ? COLLATE NOCASE OR email = ? COLLATE NOCASE').get(matricola, email);
    if (existing && (existing.active !== 0 || existing.matricola.toUpperCase() !== matricola || existing.email.toLowerCase() !== email ||
        existing.nome.toLocaleLowerCase('it') !== nome.toLocaleLowerCase('it') || existing.cognome.toLocaleLowerCase('it') !== cognome.toLocaleLowerCase('it'))) return false;
    if (existing) {
      db.prepare("UPDATE users SET password_hash = ?, verified = 1, active = 1, approved_at = NULL, approved_by = NULL, privacy_ack_at = CURRENT_TIMESTAMP, group_name = 'Generale', role = 'member', professional_role = 'sailor' WHERE id = ?")
        .run(passwordHash, existing.id);
    } else {
      db.prepare('INSERT INTO users (matricola, nome, cognome, email, password_hash, verified, privacy_ack_at) VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)').run(
        matricola, nome, cognome, email, passwordHash
      );
    }
    completeAssistedOtp(db,otpRecord.id);
    finishRegistration(db,matricola);
    db.prepare('DELETE FROM otps WHERE email = ?').run(email);
    return true;
  });
  if (!complete()) return res.status(409).json({ error: 'Account modificato durante la verifica. Ripeti la registrazione o contatta un amministratore.' });
  res.json({ success: true, message: 'Registrazione verificata. Attendi che un amministratore approvi l’accesso e assegni la qualifica.' });
});

router.post('/login', async (req, res) => {
  const matricola = typeof req.body.matricola === 'string' ? req.body.matricola.trim().toUpperCase() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!matricola || !password) return res.status(400).json({ error: 'Inserisci matricola e password.' });

  const user = db.prepare('SELECT * FROM users WHERE matricola = ? COLLATE NOCASE').get(matricola);
  if (!user || user.active !== 1 || user.verified !== 1) {
    return res.status(401).json({ error: 'Matricola o password non corretti.' });
  }

  const match = await bcrypt.compare(password, user.password_hash);
  if (!match) {
    return res.status(401).json({ error: 'Matricola o password non corretti.' });
  }

  if (!user.approved_at) return res.status(403).json({ error: 'Registrazione verificata. L’accesso sarà disponibile dopo l’approvazione e l’assegnazione della qualifica da parte di un amministratore.', code: 'PENDING_APPROVAL' });

  issueSession(res, user);

  res.json({ success: true, user: { id: user.id, matricola: user.matricola, nome: user.nome, cognome: user.cognome, email: user.email } });
});

// Rinnova il cookie solo per una sessione ancora valida e un account attivo.
// Nessuna credenziale viene conservata sul dispositivo oltre al cookie HttpOnly.
router.post('/refresh', requireAuth, (req, res) => {
  const user = db.prepare('SELECT id, matricola, nome, cognome, email, session_version FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(401).json({ error: 'Sessione non valida.' });
  issueSession(res, user);
  res.json({ success: true });
});

router.post('/logout', requireAuth, (req, res) => {
  res.clearCookie('auth_token');
  res.json({ success: true, message: 'Logout effettuato con successo.' });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT id, matricola, nome, cognome, email, role, professional_role, group_name FROM users WHERE id = ?').get(req.user.id);
  res.json({...user,theme:accountTheme(req.user.id),discussion_access:discussionAccess(req.user.id),authorization_revision:authorization.revision(),catalog_report:authorization.decide(req.user.id,'catalog.report','*',{},null,true).effective,permission_management:user.role==='admin',individual_access:Object.fromEntries(RULES.map(r=>[r.id,authorization.decide(req.user.id,r.id,'*',{},null,true).effective]))});
});

router.post('/request-update-otp', requireAuth, async (req, res) => {
  const user = db.prepare('SELECT email FROM users WHERE id = ?').get(req.user.id);
  const code = randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  const reference=db.transaction(()=>{
    db.prepare('DELETE FROM otps WHERE email = ? AND type = ?').run(user.email,'UPDATE_SECURITY');
    const result=db.prepare('INSERT INTO otps (email, code, type, expires_at) VALUES (?, ?, ?, ?)').run(user.email,code,'UPDATE_SECURITY',expiresAt);
    return createOtpReference(db,result.lastInsertRowid);
  })();

  try {
    await persistPendingWrites();
  } catch (err) {
    console.error('Persistenza OTP profilo non riuscita:', err.message);
    return res.status(503).json({ error: 'Archivio temporaneamente non disponibile. Riprova più tardi.' });
  }

  const delivered=await sendOTP(user.email,code,'UPDATE_SECURITY');
  res.json({delivered,reference,message:delivered?'Codice di sicurezza inviato alla tua email attuale.':'Invio email non confermato. Se il codice non arriva, contatta un amministratore e comunica il riferimento.'});
});

router.post('/update-profile', requireAuth, async (req, res) => {
  const { otp, newPassword } = req.body;
  const newEmail = typeof req.body.newEmail === 'string' ? req.body.newEmail.trim().toLowerCase() : req.body.newEmail;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

  if (!newEmail && !newPassword) return res.status(400).json({ error: 'Indica una modifica da applicare.' });
  if (newEmail && (typeof newEmail !== 'string' || newEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail))) {
    return res.status(400).json({ error: 'Indirizzo email non valido.' });
  }
  if (newPassword) {
    const passwordError = passwordPolicyError(newPassword);
    if (passwordError) return res.status(400).json({ error: passwordError });
  }
  if (newEmail && newEmail.toLowerCase() !== user.email.toLowerCase() && db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(newEmail)) {
    return res.status(409).json({ error: 'Indirizzo email già utilizzato.' });
  }

  const otpRecord = checkOtp(db,user.email,'UPDATE_SECURITY',otp);
  if (!otpRecord || new Date(otpRecord.expires_at) < new Date()) {
    return res.status(400).json({ error: 'Codice OTP errato o scaduto.' });
  }

  const hash=newPassword?await bcrypt.hash(newPassword,10):null;
  const changed=db.transaction(()=>{
    const current=db.prepare('SELECT id,email,session_version FROM users WHERE id=? AND active=1 AND verified=1 AND approved_at IS NOT NULL').get(user.id);
    if(!current||current.email!==user.email||current.session_version!==user.session_version)return false;
    const pending=checkOtp(db,user.email,'UPDATE_SECURITY',otp);
    if(!pending||pending.id!==otpRecord.id)return false;
    if(newEmail&&newEmail!==user.email&&db.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').get(newEmail))return false;
    if(newEmail)db.prepare('UPDATE users SET email=? WHERE id=?').run(newEmail,user.id);
    if(hash)db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash,user.id);
    completeAssistedOtp(db,pending.id);
    db.prepare('DELETE FROM otps WHERE email=?').run(user.email);
    return true;
  })();
  if(!changed)return res.status(409).json({error:'Richiesta modificata o già utilizzata. Richiedi un nuovo codice.'});
  res.json({ success: true, message: 'Profilo aggiornato con successo.' });
});

export default router;
