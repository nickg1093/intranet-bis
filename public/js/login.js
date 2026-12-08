import { beginAction } from './ui-feedback.js';
import {initFormValidation} from './form-validation-ui.js?v=1';
initFormValidation();
// Gestisce accesso, registrazione via OTP e messaggi senza dipendenze esterne.
const formLogin = document.getElementById('form-login');
const formRegister = document.getElementById('form-register');
const formOtp = document.getElementById('form-otp');
const errorBox = document.getElementById('auth-error');
const successBox = document.getElementById('auth-success');
let pendingEmail = '';

// Shared public UI feedback; keep form-level duplicate submission protection.
function beginAuthAction(form, label) {
  if (form.getAttribute('aria-busy') === 'true') return null;
  const finish = beginAction(form.querySelector('[type="submit"]'), label, form.querySelectorAll('input,button'));
  if (!finish) return null;
  form.setAttribute('aria-busy', 'true');
  return () => { form.removeAttribute('aria-busy'); finish(); };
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
  window.scrollTo({top:0,behavior:'instant'});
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
    window.location.replace(safe||destination==='/documenti'?destination:'/');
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
    const result=await postJson('/api/auth/register', {
      matricola: document.getElementById('reg-matricola').value.trim(),
      nome: document.getElementById('reg-nome').value.trim(),
      cognome: document.getElementById('reg-cognome').value.trim(),
      email,
      password: document.getElementById('reg-password').value,
      privacy_ack: document.getElementById('reg-privacy-ack').checked
    });
    pendingEmail = email.toLowerCase();
    showForm(formOtp);
    const help=document.getElementById('register-assistance');
    help.hidden=!result.reference;
    help.open=Boolean(result.reference&&result.delivered===false);
    document.getElementById('register-otp-reference').value=result.reference||'';
    document.getElementById('register-otp-feedback').textContent='';
    showMessage(result.delivered===false?'Invio email non confermato. Puoi usare il recupero assistito.':'Codice inviato. Controlla la posta e inseriscilo qui.',result.delivered!==false);
  } catch (error) {
    showMessage(error.message);
    if (error.field) { finish(); document.getElementById(`reg-${error.field}`)?.focus(); }
  } finally {
    finish();
  }
});

document.getElementById('register-otp-copy').addEventListener('click',async()=>{
  const input=document.getElementById('register-otp-reference'),feedback=document.getElementById('register-otp-feedback');
  if(!input.value)return;
  try{await navigator.clipboard.writeText(input.value);feedback.textContent='Riferimento copiato.';}
  catch{input.focus();input.select();feedback.textContent='Copia il riferimento selezionato.';}
});
document.getElementById('otp-restart').addEventListener('click',()=>{
  if(formOtp.getAttribute('aria-busy')==='true')return;
  pendingEmail='';formOtp.reset();
  document.getElementById('register-otp-reference').value='';
  showForm(formRegister);
});
formOtp.addEventListener('submit', async event => {
  event.preventDefault();
  const finish = beginAuthAction(formOtp, 'Verifica…'); if (!finish) return;
  showMessage('');
  try {
    const result = await postJson('/api/auth/verify-otp', {
      email: pendingEmail,
      ...(document.getElementById('register-otp-reference').value?{reference:document.getElementById('register-otp-reference').value}:{}),
      code: document.getElementById('otp-code').value.trim()
    });
    pendingEmail='';formOtp.reset();formRegister.reset();
    document.getElementById('register-otp-reference').value='';
    showForm(formLogin);
    showMessage(result.message || 'Registrazione verificata. Attendi l’approvazione di un amministratore.', true);
  } catch (error) {
    showMessage(error.message);
  } finally { finish(); }
});
