import nodemailer from 'nodemailer';
import { aliUtilitySender } from './mail-sender.js';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.ethereal.email',
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: false,
  auth: {
    user: process.env.SMTP_USER || '',
    // Gmail mostra la password per app in gruppi separati; Nodemailer vuole il valore continuo.
    pass: (process.env.SMTP_PASS || '').replace(/\s/g, '')
  },
  disableFileAccess: true,
  disableUrlAccess: true
});

export async function sendOTP(toEmail, code, type) {
  const subject = type === 'REGISTER'
    ? 'ALI Utility: codice per la registrazione richiesta'
    : 'ALI Utility: codice per la modifica del profilo richiesta';

  const purpose = type === 'REGISTER'
    ? 'Hai richiesto la registrazione alla piattaforma ALI Utility.'
    : 'Hai richiesto una modifica al tuo profilo sulla piattaforma ALI Utility.';
  const text = purpose + '\n\nIl tuo codice di conferma è: ' + code +
    '. Scade tra 10 minuti.\n\nSe non hai effettuato questa richiesta, ignora questa email.' +
    '\n\nALI Utility è una piattaforma indipendente, senza alcun legame con l’azienda.';

  const bridgeUrl = process.env.GMAIL_BRIDGE_URL?.trim();
  const bridgeSecret = process.env.GMAIL_BRIDGE_SECRET?.trim();
  if (bridgeUrl || bridgeSecret) {
    if (!bridgeUrl || !bridgeSecret || !/^https:\/\//i.test(bridgeUrl)) {
      console.error('Bridge Gmail non configurato correttamente; OTP non inviato.');
      return false;
    }
    try {
      const response = await fetch(bridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ secret: bridgeSecret, email: toEmail, code, type }),
        signal: AbortSignal.timeout(15_000),
        redirect: 'follow'
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) {
        console.error(`Bridge Gmail ha rifiutato l'invio OTP (HTTP ${response.status}).`);
        return false;
      }
      return true;
    } catch (err) {
      console.error('Errore di connessione al bridge Gmail:', err.name === 'TimeoutError' ? 'timeout' : err.name);
      return false;
    }
  }

  if (process.env.NODE_ENV === 'production') {
    // Render Free blocca le porte SMTP. Fallire subito evita timeout lunghi
    // e OTP in sospeso; in produzione configurare il bridge HTTPS Gmail.
    console.error('Invio OTP non configurato: Render Free blocca SMTP; configurare GMAIL_BRIDGE_URL e GMAIL_BRIDGE_SECRET.');
    return false;
  }

  if (!process.env.SMTP_USER) {
    console.log(`\n==============================================`);
    console.log(`[EMAIL SIMULATA] Destinatario: ${toEmail}`);
    console.log(`[EMAIL SIMULATA] Oggetto: ${subject}`);
    console.log(`[EMAIL SIMULATA] Codice OTP: ${code}`);
    console.log(`==============================================\n`);
    return true;
  }

  try {
    await transporter.sendMail({
      from: aliUtilitySender(process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@example.invalid'),
      to: toEmail,
      subject,
      text
    });
    return true;
  } catch (err) {
    console.error('Errore invio email:', err.name === 'TimeoutError' ? 'timeout' : err.code || err.name);
    return false;
  }
}
