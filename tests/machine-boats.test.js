import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import bcrypt from 'bcryptjs';

test('assegnazioni condivise per data di servizio, modificabili solo da admin', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'intranet-machines-'));
  process.env.DB_PATH = path.join(directory, 'test.db');
  process.env.GITHUB_TOKEN = '';
  process.env.GITHUB_DATA_REPO = '';
  process.env.NODE_ENV = 'test';
  const { default: db } = await import('../src/config/database.js');
  const { default: app } = await import('../src/app.js');
  const hash = bcrypt.hashSync('TestPass12345!', 10);
  for (const [matricola, role] of [['MACHINEADMIN', 'admin'], ['MACHINEMEMBER', 'member']])
    db.prepare('INSERT INTO users (matricola,nome,cognome,email,password_hash,verified,role,approved_at) VALUES (?,?,?,?,?,1,?,CURRENT_TIMESTAMP)')
      .run(matricola, 'Test', role, `${matricola.toLowerCase()}@example.invalid`, hash, role);
  const boat = db.prepare('INSERT INTO boats (nome,portata_passeggeri,soglia_tronchetto) VALUES (?,?,?)')
    .run('Barca di prova', 100, 80).lastInsertRowid;
  const server = createServer(app);
  const { grantFixturePrivacy } = await import('../scripts/privacy-test-fixture.mjs'); grantFixturePrivacy(db);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (url, method = 'GET', body, cookie = '') => fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body)
  });
  try {
    const admin = (await call('/api/auth/login', 'POST', { matricola: 'MACHINEADMIN', password: 'TestPass12345!' }))
      .headers.get('set-cookie').split(';')[0];
    const member = (await call('/api/auth/login', 'POST', { matricola: 'MACHINEMEMBER', password: 'TestPass12345!' }))
      .headers.get('set-cookie').split(';')[0];
    assert.equal((await call('/api/machine-boats?date=2026-11-16')).status, 401);
    const url = '/api/machine-boats/LBD0';
    const body = { service_date: '2026-11-16', boat_id: Number(boat) };
    assert.equal((await call(url, 'PUT', body, member)).status, 403);
    assert.equal((await call(url, 'PUT', body, admin)).status, 200);
    const list = await (await call('/api/machine-boats?date=2026-11-16', 'GET', null, member)).json();
    assert.equal(list.assignments.find(item => item.machine_code === 'LBD0').nome, 'Barca di prova');
    assert.equal((await (await call('/api/machine-boats?date=2026-11-17', 'GET', null, member)).json()).assignments.length, 0);
    assert.equal((await call('/api/machine-boats/NOTREAL', 'PUT', body, admin)).status, 400);
    assert.equal((await call(`${url}?date=2026-11-16`, 'DELETE', null, member)).status, 403);
    assert.equal((await call(`${url}?date=2026-11-16`, 'DELETE', null, admin)).status, 200);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM machine_boats').get().n, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});
