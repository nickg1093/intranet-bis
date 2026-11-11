import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRegistration } from '../src/services/registration-validation.js';
import { evaluateTransit } from '../public/js/transit.js';

test('la registrazione accetta una password di 12 caratteri e la matricola mostrata nel modulo', () => {
  const result = validateRegistration({ matricola: ' M-10492 ', nome: 'Mario', cognome: 'Rossi',
    email: ' MARIO@example.it ', password: 'abcdefgh1234' });
  assert.deepEqual(result.values, { matricola: 'M-10492', nome: 'Mario', cognome: 'Rossi',
    email: 'mario@example.it', password: 'abcdefgh1234' });
  assert.equal(validateRegistration({ ...result.values, matricola: '??' }).field, 'matricola');
  assert.equal(validateRegistration({ ...result.values, password: 'short' }).field, 'password');
});

test('il transito individua superamento passato e rientro futuro senza inventare misure mancanti', () => {
  const now = Date.parse('2026-11-11T12:00:00Z');
  const tide = { available: true, forecast_available: true, livello_attuale: 90,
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
