/**
 * HTTPS bridge for OTP email from Render Free to the owner's Gmail account.
 * Deploy as a web app executing as the owner. Keep the generated secret in
 * Script Properties and in Render's GMAIL_BRIDGE_SECRET setting only.
 */
const SECRET_PROPERTY = 'INTRANET_BRIDGE_SECRET';

function generateBridgeSecret() {
  let secret = PropertiesService.getScriptProperties().getProperty(SECRET_PROPERTY);
  if (!secret) {
    secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    PropertiesService.getScriptProperties().setProperty(SECRET_PROPERTY, secret);
  }
  console.log('Copy this bridge secret to Render GMAIL_BRIDGE_SECRET: ' + secret);
  return secret;
}

function doPost(event) {
  try {
    const input = JSON.parse(event?.postData?.contents || '{}');
    const expected = PropertiesService.getScriptProperties().getProperty(SECRET_PROPERTY) || '';
    if (!constantTimeEqual(String(input.secret || ''), expected)) return json({ ok: false });

    const email = String(input.email || '').trim();
    const code = String(input.code || '');
    const type = String(input.type || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code) || !['REGISTER', 'UPDATE_SECURITY'].includes(type)) {
      return json({ ok: false });
    }

    const subject = type === 'REGISTER'
      ? 'Codice di Conferma Registrazione Intranet Aziendale'
      : 'Codice di Sicurezza Modifica Profilo Aziendale';
    const body = 'Il tuo codice di sicurezza OTP è: ' + code +
      '. Scade tra 10 minuti.\n\nSe non hai richiesto questo codice, ignora questa email.';
    MailApp.sendEmail({ to: email, subject: subject, body: body, name: 'Intranet Imbarcazioni' });
    return json({ ok: true });
  } catch (error) {
    // Do not log request bodies, OTP values, email addresses, or secrets.
    console.error('OTP bridge send failed: ' + (error?.name || 'Error'));
    return json({ ok: false });
  }
}

function constantTimeEqual(a, b) {
  if (!a || !b) return false;
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}

function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
