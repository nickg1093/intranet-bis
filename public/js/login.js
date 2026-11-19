// Gestisce accesso, registrazione via OTP e messaggi senza dipendenze esterne.
const formLogin = document.getElementById('form-login');
const formRegister = document.getElementById('form-register');
const formOtp = document.getElementById('form-otp');
const errorBox = document.getElementById('auth-error');
const successBox = document.getElementById('auth-success');
let pendingEmail = '';

function showMessage(message, success = false) {
  errorBox.hidden = success || !message;
  successBox.hidden = !success || !message;
  (success ? successBox : errorBox).textContent = message || '';
}

function showForm(form) {
  [formLogin, formRegister, formOtp].forEach(item => { item.hidden = item !== form; });
  document.dispatchEvent(new Event('authformchange'));
  showMessage('');
}

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Operazione non riuscita.');
    error.field = data.field;
    throw error;
  }
  return data;
}

document.getElementById('show-register').addEventListener('click', event => {
  event.preventDefault();
  showForm(formRegister);
});

document.getElementById('show-login').addEventListener('click', event => {
  event.preventDefault();
  showForm(formLogin);
});

formLogin.addEventListener('submit', async event => {
  event.preventDefault();
  showMessage('');
  try {
    await postJson('/api/auth/login', {
      matricola: document.getElementById('login-matricola').value.trim(),
      password: document.getElementById('login-password').value
    });
    window.location.replace('/');
  } catch (error) {
    showMessage(error.message);
  }
});

formRegister.addEventListener('submit', async event => {
  event.preventDefault();
  showMessage('');
  const button = formRegister.querySelector('button[type="submit"]');
  button.disabled = true;
  const email = document.getElementById('reg-email').value.trim();
  try {
    await postJson('/api/auth/register', {
      matricola: document.getElementById('reg-matricola').value.trim(),
      nome: document.getElementById('reg-nome').value.trim(),
      cognome: document.getElementById('reg-cognome').value.trim(),
      email,
      password: document.getElementById('reg-password').value,
      privacy_ack: document.getElementById('reg-privacy-ack').checked
    });
    pendingEmail = email.toLowerCase();
    showForm(formOtp);
    showMessage('Codice inviato. Controlla la posta e inseriscilo qui.', true);
  } catch (error) {
    showMessage(error.message);
    if (error.field) document.getElementById(`reg-${error.field}`)?.focus();
  } finally {
    button.disabled = false;
  }
});

formOtp.addEventListener('submit', async event => {
  event.preventDefault();
  showMessage('');
  try {
    const result = await postJson('/api/auth/verify-otp', {
      email: pendingEmail,
      code: document.getElementById('otp-code').value.trim()
    });
    showForm(formLogin);
    showMessage(result.message || 'Email verificata. Attendi l’approvazione di un amministratore.', true);
  } catch (error) {
    showMessage(error.message);
  }
});
