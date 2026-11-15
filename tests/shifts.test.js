import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import bcrypt from 'bcryptjs';
import { shiftTotals, validDate } from '../src/services/shift-math.js';

test('conteggia in minuti ore retribuite, notturne e festive senza attribuire pause ignote', () => {
  assert.equal(validDate('2026-02-29'), false);
  const full = { shift_date: '2026-11-15', code: 'LAA3', start_time: '18:00', end_time: '00:20', paid_minutes: 380, note: '' };
  assert.deepEqual(shiftTotals(full), { worked: 380, night: 140, overtime: 0, festive: 360, festive_night: 120, festive_overtime: 0 });
  const unknown = { shift_date: '2026-11-15', code: 'LAA2', start_time: '10:15', end_time: '18:10', paid_minutes: 445, note: '' };
  assert.equal(shiftTotals(unknown).night, null);
  assert.equal(shiftTotals(unknown).overtime, 55);
});

test('turni personali isolati, serie futura e catalogo protetto', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'intranet-shifts-'));
  process.env.DB_PATH = path.join(directory, 'test.db');
  process.env.GITHUB_TOKEN = '';
  process.env.GITHUB_DATA_REPO = '';
  process.env.NODE_ENV = 'test';
  const { default: db } = await import('../src/config/database.js');
  const { default: app } = await import('../src/app.js');
  const hash = bcrypt.hashSync('TestPass12345!', 10);
  for (const n of [1, 2]) db.prepare('INSERT INTO users (matricola,nome,cognome,email,password_hash,verified) VALUES (?,?,?,?,?,1)').run(`SHIFT${n}`, 'Test', String(n), `shift${n}@example.invalid`, hash);
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (url, method = 'GET', body, cookie = '') => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body) });
  try {
    assert.equal((await request('/api/shifts/catalog')).status, 401);
    const cookies = [];
    for (const n of [1, 2]) cookies.push((await request('/api/auth/login', 'POST', { matricola: `SHIFT${n}`, password: 'TestPass12345!' })).headers.get('set-cookie').split(';')[0]);
    const catalog = await (await request('/api/shifts/catalog', 'GET', null, cookies[0])).json();
    assert.ok(catalog.items.find(item => item.codice === 'LAA1'));
    const body = { shift_date: '2026-11-16', code: 'LAA1', start_time: '06:00', end_time: '12:30', paid_minutes: 390, note: '', repeat: 'weekly', until: '2026-11-30' };
    assert.equal((await request('/api/shifts/', 'POST', body, cookies[0])).status, 201);
    const url = '/api/shifts/?from=2026-11-01&to=2026-11-30';
    const mine = await (await request(url, 'GET', null, cookies[0])).json();
    assert.equal(mine.items.length, 3);
    assert.equal(mine.totals.worked, 1170);
    assert.equal((await (await request(url, 'GET', null, cookies[1])).json()).items.length, 0);
    const id = mine.items[1].id;
    assert.equal((await request(`/api/shifts/${id}`, 'PUT', { ...body, shift_date: '2026-11-23', code: 'EDIT', scope: 'future' }, cookies[1])).status, 404);
    assert.equal((await request(`/api/shifts/${id}`, 'PUT', { ...body, shift_date: '2026-11-23', code: 'EDIT', scope: 'future_code' }, cookies[0])).status, 200);
    assert.equal((await (await request(url, 'GET', null, cookies[0])).json()).items.filter(item => item.code === 'EDIT').length, 2);
    assert.equal((await request(`/api/shifts/${id}?scope=future_code`, 'DELETE', null, cookies[0])).status, 200);
    assert.equal((await (await request(url, 'GET', null, cookies[0])).json()).items.length, 1);
  } finally {
    await new Promise(resolve => server.close(resolve)); db.close(); await rm(directory, { recursive: true, force: true });
  }
});
