import nodemailer from 'nodemailer';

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
    ? 'Codice di Conferma Registrazione Intranet Aziendale'
    : 'Codice di Sicurezza Modifica Profilo Aziendale';

  const text = `Il tuo codice di sicurezza OTP è: ${code}. Scade tra 10 minuti.\n\nSe non hai richiesto questo codice, ignora questa email.`;

  if (!process.env.SMTP_USER) {
    if (process.env.NODE_ENV === 'production') {
      console.error('SMTP non configurato: invio OTP disabilitato in produzione.');
      return false;
    }
    console.log(`\n==============================================`);
    console.log(`[EMAIL SIMULATA] Destinatario: ${toEmail}`);
    console.log(`[EMAIL SIMULATA] Oggetto: ${subject}`);
    console.log(`[EMAIL SIMULATA] Codice OTP: ${code}`);
    console.log(`==============================================\n`);
    return true;
  }

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || '"Intranet Navigazione" <no-reply@azienda.it>',
      to: toEmail,
      subject,
      text
    });
    return true;
  } catch (err) {
    console.error('Errore invio email:', err.message);
    return false;
  }
}
