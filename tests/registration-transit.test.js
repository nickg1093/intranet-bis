import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRegistration } from '../src/services/registration-validation.js';
import { passwordPolicyError } from '../src/services/password-policy.js';
import { evaluateTransit } from '../public/js/transit.js';

test('registrazione: otto caratteri, maiuscola e simbolo; matricola normalizzata', () => {
  const result = validateRegistration({ matricola: ' M-10492 ', nome: 'Mario', cognome: 'Rossi',
    email: ' MARIO@example.it ', password: 'Abcdef!8' });
  assert.deepEqual(result.values, { matricola: 'M-10492', nome: 'Mario', cognome: 'Rossi',
    email: 'mario@example.it', password: 'Abcdef!8' });
  assert.equal(validateRegistration({ ...result.values, matricola: '??' }).field, 'matricola');
  assert.equal(validateRegistration({ ...result.values, password: 'short' }).field, 'password');
  assert.ok(passwordPolicyError('abcdefgh!'));
  assert.ok(passwordPolicyError('Abcdefg8'));
  assert.ok(passwordPolicyError('Abc!123'));
  assert.equal(passwordPolicyError('Àbcdef!8'), null);
});

test('il transito individua superamento passato e rientro futuro senza inventare misure mancanti', () => {
  const now = Date.parse('2026-11-11T12:00:00Z');
  const tide = { available: true, forecast_available: true, livello_attuale: 90,
    updated_at:'2026-11-11T11:50:00Z',
    forecast_covered_until: '2026-11-11T14:00:00Z', punti: [
      { time: '2026-11-11T11:30:00Z', valore: 70, tipo: 'osservazione' },
      { time: '2026-11-11T11:40:00Z', valore: 80, tipo: 'osservazione' },
      { time: '2026-11-11T11:50:00Z', valore: 90, tipo: 'osservazione' },
      { time: '2026-11-11T12:30:00Z', valore: 80, tipo: 'previsione' },
      { time: '2026-11-11T13:00:00Z', valore: 60, tipo: 'previsione' }
    ] };
  const state = evaluateTransit(tide, 75, now);
  assert.equal(state.allowed, false);
  assert.equal(state.since, Date.parse('2026-11-11T11:35:00Z'));
  assert.equal(state.change, Date.parse('2026-11-11T12:37:30Z'));
  assert.equal(state.changeKind, 'rientro');
  assert.equal(evaluateTransit({ ...tide, available: false }, 75, now), null);
});
