import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import bcrypt from 'bcryptjs';

test('solo admin chiude; ogni dipendente riapre; il reset invalida il login', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'intranet-auth-test-'));
  process.env.DB_PATH = path.join(directory, 'test.db');
  process.env.GITHUB_TOKEN = '';
  process.env.GITHUB_DATA_REPO = '';
  process.env.NODE_ENV = 'test';
  const { default: db } = await import('../src/config/database.js');
  const { default: app } = await import('../src/app.js');
  const hash = bcrypt.hashSync('TestPass12345!', 10);
  const admin = db.prepare("INSERT INTO users (matricola,nome,cognome,email,password_hash,verified,role) VALUES ('ADMIN1','Admin','Prova','admin@example.invalid',?,1,'admin')").run(hash).lastInsertRowid;
  const member = db.prepare("INSERT INTO users (matricola,nome,cognome,email,password_hash,verified,role,professional_role) VALUES ('MEMBER1','Membro','Prova','member@example.invalid',?,1,'member','captain')").run(hash).lastInsertRowid;
  db.prepare("INSERT INTO users (matricola,nome,cognome,email,password_hash,verified,role,professional_role) VALUES ('SAILOR1','Marinaio','Prova','sailor@example.invalid',?,1,'member','sailor')").run(hash);
  const boat = db.prepare("INSERT INTO boats (nome,portata_passeggeri) VALUES ('Prova',20)").run().lastInsertRowid;
  const report = db.prepare("INSERT INTO reports (code,boat_id,user_id,ambitos,descrizione_std,stato) VALUES ('SEG-TEST-1',?,?,'Motore','Prova','APERT')").run(boat, member).lastInsertRowid;
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body, cookie) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie || '' }, body: JSON.stringify(body) });
  try {
    const health = await fetch(base + '/healthz');
    assert.equal(health.status, 200);
    assert.equal(await health.text(), 'OK');
    assert.equal((await fetch(base + '/js/theme-init.js')).status, 200);
    assert.equal((await fetch(base + '/js/app.js')).status, 401);
    assert.equal((await fetch(base + '/api/tide/version')).status, 401);
    assert.equal((await fetch(base + '/api/auth/login')).status, 404);
    const adminLogin = await post('/api/auth/login', { matricola: 'ADMIN1', password: 'TestPass12345!' });
    const memberLogin = await post('/api/auth/login', { matricola: 'MEMBER1', password: 'TestPass12345!' });
    const sailorLogin = await post('/api/auth/login', { matricola: 'SAILOR1', password: 'TestPass12345!' });
    assert.equal(adminLogin.status, 200);
    assert.equal(memberLogin.status, 200);
    assert.equal(sailorLogin.status, 200);
    const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];
    const memberCookie = memberLogin.headers.get('set-cookie').split(';')[0];
    const sailorCookie = sailorLogin.headers.get('set-cookie').split(';')[0];
    const foreignOrigin = await fetch(base + '/api/auth/refresh', {
      method: 'POST', headers: { Origin: 'https://example.invalid', Cookie: memberCookie }
    });
    assert.equal(foreignOrigin.status, 403);
    const foreignFetchSite = await fetch(base + '/api/auth/refresh', {
      method: 'POST', headers: { Origin: base, 'Sec-Fetch-Site': 'cross-site', Cookie: memberCookie }
    });
    assert.equal(foreignFetchSite.status, 403);
    assert.equal((await fetch(base + '/api/admin/usage', { headers: { Cookie: memberCookie } })).status, 403);
    const usage = await fetch(base + '/api/admin/usage', { headers: { Cookie: adminCookie } });
    assert.equal(usage.status, 200);
    assert.ok((await usage.json()).requests > 0);
    const renewed = await post('/api/auth/refresh', {}, memberCookie);
    assert.equal(renewed.status, 200);
    assert.match(renewed.headers.get('set-cookie'), /^auth_token=/);
    assert.equal((await post('/api/auth/refresh', {})).status, 401);
    const boatsResponse = await fetch(base + '/api/boats', { headers: { Cookie: memberCookie } });
    assert.equal(boatsResponse.status, 200);
    assert.equal((await boatsResponse.json())[0].previsione_tronchetto, undefined);
    assert.equal((await post('/api/reports/update', { report_id: report, azione: 'MARCA_RISOLTO' }, memberCookie)).status, 403);
    assert.equal((await fetch(base + '/api/reports/all', { headers: { Cookie: sailorCookie } })).status, 200);
    assert.equal((await post('/api/reports/update', { report_id: report, azione: 'COMMENTO', commento: 'Prova' }, sailorCookie)).status, 403);
    assert.equal((await post('/api/reports/update', { report_id: report, azione: 'CONFERMA_PRESENTE' }, sailorCookie)).status, 403);
    assert.equal((await post('/api/reports/create', { boat_id: boat, ambito: 'Motore' }, sailorCookie)).status, 403);
    const inspector = await fetch(base + '/api/admin/users/' + db.prepare("SELECT id FROM users WHERE matricola = 'SAILOR1'").get().id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ role: 'member', professional_role: 'inspector' })
    });
    assert.equal(inspector.status, 200);
    assert.equal(db.prepare("SELECT professional_role FROM users WHERE matricola = 'SAILOR1'").get().professional_role, 'inspector');
    assert.notEqual((await post('/api/reports/create', { boat_id: boat, ambito: 'Motore' }, sailorCookie)).status, 403);
    assert.equal((await post('/api/reports/update', { report_id: report, azione: 'MARCA_RISOLTO' }, adminCookie)).status, 200);
    assert.equal(db.prepare('SELECT stato FROM reports WHERE id = ?').get(report).stato, 'RISOL');
    assert.equal((await post('/api/reports/update', { report_id: report, azione: 'CONFERMA_PRESENTE' }, memberCookie)).status, 200);
    assert.equal(db.prepare('SELECT stato FROM reports WHERE id = ?').get(report).stato, 'APERT');
    assert.equal((await post(`/api/admin/users/${member}/reset`, {}, adminCookie)).status, 200);
    assert.equal((await post('/api/auth/login', { matricola: 'MEMBER1', password: 'TestPass12345!' })).status, 401);
    assert.equal((await fetch(base + '/api/reports/summary', { headers: { Cookie: memberCookie } })).status, 401);
    assert.equal((await post('/api/auth/refresh', {}, memberCookie)).status, 401);
    assert.equal(db.prepare('SELECT user_id FROM reports WHERE id = ?').get(report).user_id, member);
    db.prepare('INSERT INTO otps (email,code,type,payload,expires_at) VALUES (?,?,?,?,?)').run(
      'member@example.invalid', '123456', 'REGISTER',
      JSON.stringify({ matricola: 'MEMBER1', nome: 'Membro', cognome: 'Prova', passwordHash: hash }),
      new Date(Date.now() + 60_000).toISOString()
    );
    assert.equal((await post('/api/auth/verify-otp', { email: 'MEMBER@example.invalid', code: '123456' })).status, 200);
    assert.equal(db.prepare('SELECT id, nome, active FROM users WHERE matricola = ?').get('MEMBER1').id, member);
    assert.equal(db.prepare('SELECT nome FROM users WHERE id = ?').get(member).nome, 'Membro');
    assert.equal((await post('/api/auth/login', { matricola: 'member1', password: 'TestPass12345!' })).status, 200);
    const list = await (await fetch(base + '/api/reports/all', { headers: { Cookie: adminCookie } })).json();
    assert.equal(list.total, 1);
    assert.equal(list.items[0].code, 'SEG-TEST-1');
    const catalogResponse = await fetch(base + '/api/reports/standard-options', { headers: { Cookie: adminCookie } });
    assert.equal(catalogResponse.status, 200);
    const catalog = await catalogResponse.json();
    assert.ok(catalog['Propulsione e manovra']['Bow thruster'].includes('Non si attiva'));
    assert.ok(catalog['Plancia e navigazione'].Radar.includes('Immagine assente o instabile'));
    assert.ok(catalog['Sicurezza e antincendio'].Estintori.length > 0);
    const chosen = { boat_id: boat, ambito: 'Propulsione e manovra', componente: 'Bow thruster', anomalia: 'Non si attiva' };
    assert.equal((await post('/api/reports/create', { ...chosen, anomalia: 'Valore inventato' }, memberCookie)).status, 400);
    const created = await post('/api/reports/create', chosen, memberCookie);
    assert.equal(created.status, 200);
    const saved = db.prepare('SELECT ambitos, descrizione_std FROM reports WHERE id = ?').get((await created.json()).report_id);
    assert.equal(saved.ambitos, chosen.ambito);
    assert.equal(saved.descrizione_std, 'Bow thruster — Non si attiva');
    db.prepare('INSERT INTO otps (email,code,type,expires_at) VALUES (?,?,?,?)').run(
      'member@example.invalid', '654321', 'UPDATE_SECURITY', new Date(Date.now() + 60_000).toISOString());
    assert.equal((await post('/api/auth/update-profile', { otp: '654321', newPassword: 'abcdefgh' }, memberCookie)).status, 400);
    assert.equal((await post('/api/auth/update-profile', { otp: '654321', newPassword: 'Newpass!8' }, memberCookie)).status, 200);
    assert.equal((await post('/api/auth/login', { matricola: 'MEMBER1', password: 'TestPass12345!' })).status, 401);
    assert.equal((await post('/api/auth/login', { matricola: 'MEMBER1', password: 'Newpass!8' })).status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});
