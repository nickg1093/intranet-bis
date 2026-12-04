/** Normalizza e valida i dati prima di creare un OTP di registrazione. */
import { passwordPolicyError } from './password-policy.js';
export function validateRegistration(input = {}) {
  const values = {
    matricola: typeof input.matricola === 'string' ? input.matricola.trim().toUpperCase() : '',
    nome: typeof input.nome === 'string' ? input.nome.trim() : '',
    cognome: typeof input.cognome === 'string' ? input.cognome.trim() : '',
    email: typeof input.email === 'string' ? input.email.trim().toLowerCase() : '',
    password: typeof input.password === 'string' ? input.password : ''
  };
  if (!/^[a-zA-Z0-9][a-zA-Z0-9/-]{0,19}$/.test(values.matricola)) {
    return { field: 'matricola', error: 'La matricola deve contenere da 1 a 20 lettere, numeri, trattini o barre.' };
  }
  for (const field of ['nome', 'cognome']) {
    if (values[field].length < 2 || values[field].length > 80 || /[<>\x00-\x1F]/.test(values[field])) {
      return { field, error: `${field === 'nome' ? 'Il nome' : 'Il cognome'} deve contenere da 2 a 80 caratteri.` };
    }
  }
  if (values.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
    return { field: 'email', error: 'Inserisci un indirizzo email valido.' };
  }
  const passwordError = passwordPolicyError(values.password);
  if (passwordError) return { field: 'password', error: passwordError };
  return { values };
}
