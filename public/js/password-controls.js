// Stesso controllo accessibile per login, registrazione e area personale.
const policyHint = 'Da 8 a 128 caratteri, con almeno una lettera maiuscola e un carattere speciale.';
const validNewPassword = value => value.length >= 8 && value.length <= 128 &&
  /\p{Lu}/u.test(value) && /[^\p{L}\p{N}\s]/u.test(value);

function hidePassword(button) {
  const input = document.getElementById(button.dataset.passwordToggle);
  if (!input) return;
  input.type = 'password';
  button.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-label', 'Mostra password');
  button.title = 'Mostra password';
  button.querySelector('use')?.setAttribute('href', '/icons/sprite.svg#i-eye');
}

for (const button of document.querySelectorAll('[data-password-toggle]')) {
  const input = document.getElementById(button.dataset.passwordToggle);
  if (!input) continue;
  button.title = 'Mostra password';
  button.addEventListener('click', () => {
    if (input.type === 'text') return hidePassword(button);
    input.type = 'text';
    button.setAttribute('aria-pressed', 'true');
    button.setAttribute('aria-label', 'Nascondi password');
    button.title = 'Nascondi password';
    button.querySelector('use')?.setAttribute('href', '/icons/sprite.svg#i-eye-off');
  });
}

// Il login verifica le credenziali esistenti. La nuova regola si applica solo
// alla creazione e alla modifica; il server esegue comunque la verifica finale.
for (const id of ['reg-password', 'prof-pass']) {
  const input = document.getElementById(id);
  if (!input) continue;
  const validate = () => input.setCustomValidity(input.value && !validNewPassword(input.value) ? policyHint : '');
  input.addEventListener('input', validate);
  input.addEventListener('invalid', validate);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) document.querySelectorAll('[data-password-toggle]').forEach(hidePassword);
});
document.addEventListener('authformchange', () =>
  document.querySelectorAll('[data-password-toggle]').forEach(hidePassword));
