// Gestisce accesso, registrazione via OTP e messaggi senza dipendenze esterne.
const formLogin = document.getElementById('form-login');
const formRegister = document.getElementById('form-register');
const formOtp = document.getElementById('form-otp');
const errorBox = document.getElementById('auth-error');
const successBox = document.getElementById('auth-success');
let pendingEmail = '';

// La schermata pubblica non importa moduli riservati dell'applicazione.
// Il blocco del modulo evita doppi invii di credenziali o codici OTP.
function beginAuthAction(form, label) {
  if (form.getAttribute('aria-busy') === 'true') return null;
  const button = form.querySelector('[type="submit"]'), content = [...button.childNodes];
  const states = [...form.querySelectorAll('input,button')].map(control => [control, control.disabled]);
  const spinner = document.createElement('span'); spinner.className = 'ui-spinner'; spinner.setAttribute('aria-hidden', 'true');
  form.setAttribute('aria-busy', 'true'); button.replaceChildren(spinner, document.createTextNode(label));
  states.forEach(([control]) => { control.disabled = true; });
  let released = false;
  return () => {
    if (released) return; released = true;
    form.removeAttribute('aria-busy'); button.replaceChildren(...content);
    states.forEach(([control, disabled]) => { control.disabled = disabled; });
  };
}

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
  if (formLogin.getAttribute('aria-busy') === 'true') return;
  showForm(formRegister);
});

document.getElementById('show-login').addEventListener('click', event => {
  event.preventDefault();
  if (formRegister.getAttribute('aria-busy') === 'true') return;
  showForm(formLogin);
});

formLogin.addEventListener('submit', async event => {
  event.preventDefault();
  const finish = beginAuthAction(formLogin, 'Accesso…'); if (!finish) return;
  showMessage('');
  try {
    await postJson('/api/auth/login', {
      matricola: document.getElementById('login-matricola').value.trim(),
      password: document.getElementById('login-password').value
    });
    const destination=new URLSearchParams(window.location.search).get('returnTo')||'';
    const safe=/^\/cambi(?:\?richiesta=[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?$/i.test(destination);
    window.location.replace(safe?destination:'/');
  } catch (error) {
    showMessage(error.message);
  } finally { finish(); }
});

formRegister.addEventListener('submit', async event => {
  event.preventDefault();
  const finish = beginAuthAction(formRegister, 'Invio codice…'); if (!finish) return;
  showMessage('');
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
    if (error.field) { finish(); document.getElementById(`reg-${error.field}`)?.focus(); }
  } finally {
    finish();
  }
});

formOtp.addEventListener('submit', async event => {
  event.preventDefault();
  const finish = beginAuthAction(formOtp, 'Verifica…'); if (!finish) return;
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
  } finally { finish(); }
});
