import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import bcrypt from 'bcryptjs';

test('approvazione dopo OTP, accesso chat per qualifica e reset della sessione', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'intranet-auth-test-'));
  process.env.DB_PATH = path.join(directory, 'test.db');
  process.env.GITHUB_TOKEN = '';
  process.env.GITHUB_DATA_REPO = '';
  process.env.NODE_ENV = 'test';
  const { default: db } = await import('../src/config/database.js');
  const { default: app } = await import('../src/app.js');
  const hash = bcrypt.hashSync('TestPass12345!', 10);
  const addUser = (matricola, professionalRole, role = 'member', approved = true) => db.prepare(`
    INSERT INTO users (matricola,nome,cognome,email,password_hash,verified,role,professional_role,approved_at)
    VALUES (?,?,?,?,?,1,?,?,?)`).run(matricola, matricola, 'Prova', `${matricola.toLowerCase()}@example.invalid`, hash,
      role, professionalRole, approved ? new Date().toISOString() : null).lastInsertRowid;
  const admin = addUser('ADMIN1', 'captain', 'admin');
  const captain = addUser('CAPTAIN1', 'captain');
  addUser('SAILOR1', 'sailor');
  const pending = addUser('PENDING1', 'sailor', 'member', false);
  const boat = db.prepare("INSERT INTO boats (nome,portata_passeggeri) VALUES ('Prova',20)").run().lastInsertRowid;
  const { grantFixturePrivacy } = await import('../scripts/privacy-test-fixture.mjs'); grantFixturePrivacy(db);
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (url, method = 'GET', body, cookie = '') => fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body)
  });
  const login = async matricola => {
    const response = await call('/api/auth/login', 'POST', { matricola, password: 'TestPass12345!' });
    return { response, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  try {
    assert.equal((await call('/healthz')).status, 200);
    assert.equal((await call('/legal.html')).status, 200);
    assert.equal((await call('/js/app.js')).status, 401);
    const pendingLogin = await login('PENDING1');
    assert.equal(pendingLogin.response.status, 403);
    assert.equal((await pendingLogin.response.json()).code, 'PENDING_APPROVAL');
    const adminLogin = await login('ADMIN1');
    const captainLogin = await login('CAPTAIN1');
    const sailorLogin = await login('SAILOR1');
    for (const entry of [adminLogin, captainLogin, sailorLogin]) assert.equal(entry.response.status, 200);
    const adminCookie = adminLogin.cookie, captainCookie = captainLogin.cookie, sailorCookie = sailorLogin.cookie;
    const initialSummary=await call('/api/chat/boats','GET',null,captainCookie);
    assert.equal(initialSummary.status,200);
    const tag=initialSummary.headers.get('etag');assert.ok(tag);
    const unchanged=await fetch(base+'/api/chat/boats',{headers:{Cookie:captainCookie,'If-None-Match':tag}});
    assert.equal(unchanged.status,304);assert.equal(await unchanged.text(),'');
    const forbiddenCached=await fetch(base+'/api/chat/boats',{headers:{Cookie:sailorCookie,'If-None-Match':tag}});
    assert.equal(forbiddenCached.status,403);
    const accountSummary=await fetch(base+'/api/chat/boats',{headers:{Cookie:adminCookie,'If-None-Match':tag}});
    assert.equal(accountSummary.status,200);assert.notEqual(accountSummary.headers.get('etag'),tag);

    assert.equal((await call('/api/chat/messages', 'GET', null, sailorCookie)).status, 403);
    assert.equal((await call('/api/chat/summary', 'GET', null, sailorCookie)).status, 403);
    assert.equal((await call('/api/chat/messages', 'POST', { boat_id: boat, body: 'Verificare timoneria' }, sailorCookie)).status, 403);
    assert.equal((await call('/api/reports/all', 'GET', null, captainCookie)).status, 404);
    const usersResponse = await call('/api/admin/users', 'GET', null, adminCookie);
    assert.match(usersResponse.headers.get('cache-control'), /no-store/);
    const users = await usersResponse.json();
    assert.equal(users.find(user => user.id === pending).approved_at, null);
    assert.equal((await call(`/api/admin/users/${pending}/approve`, 'POST', { professional_role: 'invalid' }, adminCookie)).status, 400);
    assert.equal((await call(`/api/admin/users/${pending}/approve`, 'POST', { professional_role: 'inspector' }, captainCookie)).status, 403);
    assert.equal((await call(`/api/admin/users/${pending}/approve`, 'POST', { professional_role: 'inspector', role: 'superuser' }, adminCookie)).status, 400);
    assert.equal((await call(`/api/admin/users/${pending}/approve`, 'POST', { professional_role: 'inspector', group_name: 'X' }, adminCookie)).status, 400);
    assert.equal((await call(`/api/admin/users/${pending}/approve`, 'POST', { professional_role: 'inspector', role: 'member', group_name: 'Navigazione' }, adminCookie)).status, 200);
    const refreshedUsers = await (await call('/api/admin/users', 'GET', null, adminCookie)).json();
    assert.equal(refreshedUsers.find(user => user.id === pending).group_name, 'Navigazione');
    assert.equal(refreshedUsers.find(user => user.id === pending).professional_role, 'inspector');
    const inspectorLogin = await login('PENDING1');
    assert.equal(inspectorLogin.response.status, 200);
    const created = await call('/api/chat/messages', 'POST', { boat_id: boat, body: 'Verificare timoneria' }, inspectorLogin.cookie);
    assert.equal(created.status, 201);
    const messageId = (await created.json()).id;
    const messages = await (await call(`/api/chat/messages?boat_id=${boat}`, 'GET', null, captainCookie)).json();
    assert.equal(messages.items[0].body, 'Verificare timoneria');
    const secondSession = (await login('CAPTAIN1')).cookie;
    const readUrl = `/api/chat/boats/${boat}/read`;
    const readBefore = await call('/api/chat/boats', 'GET', null, secondSession);
    assert.equal((await readBefore.json()).find(item=>item.id===boat).last_read_id,0);
    assert.equal((await call(readUrl, 'PUT', {last_read_id:messageId}, sailorCookie)).status,403);
    assert.equal((await call(readUrl, 'PUT', {last_read_id:messageId+1000}, captainCookie)).status,400);
    assert.equal((await call(readUrl, 'PUT', {last_read_id:messageId}, captainCookie)).status,200);
    const readAfter = await fetch(base+'/api/chat/boats',{headers:{Cookie:secondSession,'If-None-Match':readBefore.headers.get('etag')}});
    assert.equal(readAfter.status,200);
    assert.equal((await readAfter.json()).find(item=>item.id===boat).last_read_id,messageId);
    assert.equal((await (await call('/api/chat/boats','GET',null,adminCookie)).json()).find(item=>item.id===boat).last_read_id,0);
    assert.equal(messages.items[0].qualification, 'inspector');
    assert.equal((await call(`/api/chat/messages/${messageId}`, 'DELETE', null, captainCookie)).status, 403);
    assert.equal((await call(`/api/chat/messages/${messageId}`, 'DELETE', null, adminCookie)).status, 200);
    assert.equal((await (await call('/api/chat/summary', 'GET', null, adminCookie)).json()).total, 0);
    assert.equal((await call(`/api/admin/users/${captain}/reset`, 'POST', {}, adminCookie)).status, 200);
    assert.equal((await call('/api/chat/messages', 'GET', null, captainCookie)).status, 401);
    assert.equal((await login('CAPTAIN1')).response.status, 401);
    assert.equal(db.prepare('SELECT user_id FROM boat_chat_messages WHERE id = ?').get(messageId).user_id, pending);
    db.prepare("UPDATE users SET professional_role = 'sailor' WHERE id = ?").run(admin);
    assert.equal((await call('/api/chat/messages', 'GET', null, adminCookie)).status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});
