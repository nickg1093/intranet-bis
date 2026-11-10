import { Router } from 'express';
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../config/database.js';
import { sendOTP } from '../services/service.js';
import { requireAuth } from '../middleware/auth.js';
import { getJwtSecret } from '../config/security.js';
import { persistPendingWrites } from '../config/database.js';

const router = Router();

router.post('/register', async (req, res) => {
  const { matricola, nome, cognome, email, password } = req.body;

  if (!matricola || !nome || !cognome || !email || !password) {
    return res.status(400).json({ error: 'Tutti i campi sono obbligatori.' });
  }

  const existing = db.prepare('SELECT * FROM users WHERE matricola = ? OR email = ?').get(matricola, email);
  if (existing && (existing.active !== 0 || existing.matricola !== matricola || existing.email !== email)) {
    return res.status(400).json({ error: 'Matricola o Email già registrate nel sistema.' });
  }

  const code = randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  const passwordHash = await bcrypt.hash(password, 10);
  const payload = JSON.stringify({ matricola, nome, cognome, email, passwordHash });

  db.prepare('DELETE FROM otps WHERE email = ? AND type = ?').run(email, 'REGISTER');
  db.prepare('INSERT INTO otps (email, code, type, payload, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    email, code, 'REGISTER', payload, expiresAt
  );

  // Conferma la persistenza cifrata prima di inviare il codice: ogni OTP ricevuto deve essere verificabile dopo un riavvio.
  try {
    await persistPendingWrites();
  } catch (err) {
    console.error('Persistenza OTP registrazione non riuscita:', err.message);
    return res.status(503).json({ error: 'Archivio temporaneamente non disponibile. Riprova più tardi.' });
  }

  if (!await sendOTP(email, code, 'REGISTER')) {
    db.prepare('DELETE FROM otps WHERE email = ? AND type = ?').run(email, 'REGISTER');
    return res.status(503).json({ error: 'Invio email non disponibile. Riprova più tardi.' });
  }
  res.json({ message: 'Codice OTP di verifica inviato alla mail indicata.' });
});

router.post('/verify-otp', (req, res) => {
  const { email, code } = req.body;

  const otpRecord = db.prepare('SELECT * FROM otps WHERE email = ? AND code = ? AND type = ?').get(email, code, 'REGISTER');
  if (!otpRecord) {
    return res.status(400).json({ error: 'Codice OTP errato o scaduto.' });
  }

  if (new Date(otpRecord.expires_at) < new Date()) {
    return res.status(400).json({ error: 'Codice OTP scaduto. Ripetere la registrazione.' });
  }

  const { matricola, nome, cognome, passwordHash } = JSON.parse(otpRecord.payload);

  const inactive = db.prepare('SELECT id FROM users WHERE matricola = ? AND email = ? AND active = 0').get(matricola, email);
  if (inactive) {
    db.prepare("UPDATE users SET nome = ?, cognome = ?, password_hash = ?, verified = 1, active = 1, group_name = 'Generale', role = 'member' WHERE id = ?")
      .run(nome, cognome, passwordHash, inactive.id);
  } else {
    db.prepare('INSERT INTO users (matricola, nome, cognome, email, password_hash, verified) VALUES (?, ?, ?, ?, ?, 1)').run(
      matricola, nome, cognome, email, passwordHash
    );
  }

  db.prepare('DELETE FROM otps WHERE email = ?').run(email);
  res.json({ success: true, message: 'Registrazione completata con successo. Ora puoi effettuare il login.' });
});

router.post('/login', async (req, res) => {
  const { matricola, password } = req.body;

  const user = db.prepare('SELECT * FROM users WHERE matricola = ?').get(matricola);
  if (!user || user.active !== 1 || user.verified !== 1) {
    return res.status(401).json({ error: 'Matricola o password non corretti.' });
  }

  const match = await bcrypt.compare(password, user.password_hash);
  if (!match) {
    return res.status(401).json({ error: 'Matricola o password non corretti.' });
  }

  const token = jwt.sign(
    { id: user.id, matricola: user.matricola, nome: user.nome, cognome: user.cognome, email: user.email },
    getJwtSecret(),
    { expiresIn: '12h' }
  );

  res.cookie('auth_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 12 * 3600 * 1000
  });

  res.json({ success: true, user: { id: user.id, matricola: user.matricola, nome: user.nome, cognome: user.cognome, email: user.email } });
});

router.post('/logout', requireAuth, (req, res) => {
  res.clearCookie('auth_token');
  res.json({ success: true, message: 'Logout effettuato con successo.' });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT id, matricola, nome, cognome, email, role, group_name FROM users WHERE id = ?').get(req.user.id);
  res.json(user);
});

router.post('/request-update-otp', requireAuth, async (req, res) => {
  const user = db.prepare('SELECT email FROM users WHERE id = ?').get(req.user.id);
  const code = randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  db.prepare('DELETE FROM otps WHERE email = ? AND type = ?').run(user.email, 'UPDATE_SECURITY');
  db.prepare('INSERT INTO otps (email, code, type, expires_at) VALUES (?, ?, ?, ?)').run(
    user.email, code, 'UPDATE_SECURITY', expiresAt
  );

  try {
    await persistPendingWrites();
  } catch (err) {
    console.error('Persistenza OTP profilo non riuscita:', err.message);
    return res.status(503).json({ error: 'Archivio temporaneamente non disponibile. Riprova più tardi.' });
  }

  if (!await sendOTP(user.email, code, 'UPDATE_SECURITY')) {
    db.prepare('DELETE FROM otps WHERE email = ? AND type = ?').run(user.email, 'UPDATE_SECURITY');
    return res.status(503).json({ error: 'Invio email non disponibile. Riprova più tardi.' });
  }
  res.json({ message: 'Codice di sicurezza inviato alla tua email attuale.' });
});

router.post('/update-profile', requireAuth, async (req, res) => {
  const { otp, newEmail, newPassword } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

  const otpRecord = db.prepare('SELECT * FROM otps WHERE email = ? AND code = ? AND type = ?').get(user.email, otp, 'UPDATE_SECURITY');
  if (!otpRecord || new Date(otpRecord.expires_at) < new Date()) {
    return res.status(400).json({ error: 'Codice OTP errato o scaduto.' });
  }

  if (newEmail) {
    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(newEmail, user.id);
  }
  if (newPassword) {
    const hash = await bcrypt.hash(newPassword, 10);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
  }

  db.prepare('DELETE FROM otps WHERE email = ?').run(user.email);
  res.json({ success: true, message: 'Profilo aggiornato con successo.' });
});

export default router;
