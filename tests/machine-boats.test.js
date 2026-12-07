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
    assert.equal((await call(url, 'PUT', body, admin)).status, 409);
    body.revision=(await (await call(url+'/plan?date=2026-11-16','GET',null,admin)).json()).revision;
    assert.equal((await call(url, 'PUT', body, admin)).status, 200);
    const list = await (await call('/api/machine-boats?date=2026-11-16', 'GET', null, member)).json();
    assert.equal(list.assignments.find(item => item.machine_code === 'LBD0').nome, 'Barca di prova');
    assert.equal((await (await call('/api/machine-boats?date=2026-11-17', 'GET', null, member)).json()).assignments.length, 0);
    assert.equal((await call('/api/machine-boats/NOTREAL', 'PUT', body, admin)).status, 400);
    assert.equal((await call(`${url}?date=2026-11-16`, 'DELETE', null, member)).status, 403);
    assert.equal((await call(`${url}?date=2026-11-16`, 'DELETE', null, admin)).status, 409);
    const deleteRevision=(await (await call(url+'/plan?date=2026-11-16','GET',null,admin)).json()).revision;
    assert.equal((await call(`${url}?date=2026-11-16&revision=${deleteRevision}`, 'DELETE', null, admin)).status, 200);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM machine_boats').get().n, 0);


    // New editor uses the authoritative, versioned plan. Every action is previewed
    // and stale revisions cannot overwrite a later administrator's change.
    const planUrl=url+'/plan?date=2026-11-16';
    const getPlan=async()=>await (await call(planUrl,'GET',null,admin)).json();
    const p0=await getPlan();const later=p0.options.find(o=>o.kind==='departure'&&o.second>p0.from);
    assert.ok(later);
    const input={service_date:'2026-11-16',revision:p0.revision,operation:'add',start:{kind:'departure',trip_id:later.trip_id,stop_sequence:later.stop_sequence},boat_id:Number(boat),confirmed:true};
    assert.equal((await call(url+'/preview','POST',input,member)).status,403);
    const previewBand=await (await call(url+'/preview','POST',input,admin)).json();
    assert.equal(previewBand.after[0].boat_id,null);
    assert.equal(previewBand.after[1].boat_id,Number(boat));
    assert.equal((await call(url+'/plan','PUT',{...input,start:{kind:'time',time:'14:30'}},admin)).status,400);
    assert.equal((await call(url+'/plan','PUT',{...input,start:{kind:'stop',trip_id:later.trip_id,stop_sequence:later.stop_sequence}},admin)).status,400);
    assert.equal((await call(url+'/plan','PUT',{...input,confirmed:false},admin)).status,400);
    assert.equal((await call(url+'/plan','PUT',input,admin)).status,200);
    assert.equal((await call(url+'/plan','PUT',input,admin)).status,409);
    const p1=await getPlan();assert.equal(p1.bands[0].boat_id,null);assert.equal(p1.bands[1].boat_id,Number(boat));
    const remove={service_date:'2026-11-16',revision:p1.revision,operation:'remove',target_start:later.second,confirmed:true};
    assert.equal((await call(url+'/plan','PUT',remove,member)).status,403);
    assert.equal((await call(url+'/plan','PUT',remove,admin)).status,200);
    assert.equal((await getPlan()).bands[1].boat_id,null);
    // Reset synthetic rows only, to preserve the independent legacy-copy test.
    db.prepare('DELETE FROM machine_boat_changes WHERE service_date=? AND machine_code=?').run('2026-11-16','LBD0');

    // Copia sicura: sole macchine presenti nei due giorni, assegnazioni
    // esistenti rispettate, autorizzazione amministrativa e idempotenza.
    const day16 = await (await call('/api/machine-boats?date=2026-11-16', 'GET', null, admin)).json();
    const day17 = await (await call('/api/machine-boats?date=2026-11-17', 'GET', null, admin)).json();
    const common = day16.machines.filter(code => day17.machines.includes(code));
    assert.ok(common.length >= 2, 'Il test richiede due turni macchina validi in entrambi i giorni');
    const otherBoat = db.prepare('INSERT INTO boats (nome,portata_passeggeri) VALUES (?,?)')
      .run('Barca già assegnata', 80).lastInsertRowid;
    const administrator = db.prepare("SELECT id FROM users WHERE matricola = 'MACHINEADMIN'").get();
    const create = db.prepare('INSERT INTO machine_boats (service_date,machine_code,boat_id,updated_by) VALUES (?,?,?,?)');
    create.run('2026-11-16', common[0], Number(boat), administrator.id);
    create.run('2026-11-16', common[1], Number(boat), administrator.id);
    create.run('2026-11-17', common[1], Number(otherBoat), administrator.id);
    const previewUrl = '/api/machine-boats/copy-previous?date=2026-11-17';
    assert.equal((await call(previewUrl, 'GET', null, member)).status, 403);
    const preview = await (await call(previewUrl, 'GET', null, admin)).json();
    assert.equal(preview.previousDate, '2026-11-16');
    assert.ok(preview.items.some(row => row.machine_code === common[0]));
    assert.equal(preview.items.some(row => row.machine_code === common[1]), false);
    assert.equal(preview.preservedCount >= 1, true);
    assert.equal((await call('/api/machine-boats/copy-previous', 'POST',
      { service_date: '2026-11-17' }, member)).status, 403);
    assert.equal((await call('/api/machine-boats/copy-previous', 'POST',
      { service_date: '2026-13-99' }, admin)).status, 400);
    const copiedResponse = await call('/api/machine-boats/copy-previous', 'POST',
      { service_date: '2026-11-17', revision:preview.revision }, admin);
    assert.equal(copiedResponse.status, 200);
    const copied = await copiedResponse.json();
    assert.ok(copied.copied >= 1);
    const assignments = await (await call('/api/machine-boats?date=2026-11-17', 'GET', null, admin)).json();
    assert.equal(assignments.assignments.find(row => row.machine_code === common[0]).boat_id, Number(boat));
    assert.equal(assignments.assignments.find(row => row.machine_code === common[1]).boat_id, Number(otherBoat));
    assert.equal((await call('/api/machine-boats/copy-previous','POST',{service_date:'2026-11-17',revision:preview.revision},admin)).status,409);
    const nextPreview=await (await call(previewUrl,'GET',null,admin)).json();
    const duplicateCopy = await (await call('/api/machine-boats/copy-previous', 'POST',
      { service_date: '2026-11-17', revision:nextPreview.revision }, admin)).json();
    assert.equal(duplicateCopy.copied, 0);
    // La copia non blocca le successive modifiche manuali.
    const manualRevision=(await (await call('/api/machine-boats/'+common[0]+'/plan?date=2026-11-17','GET',null,admin)).json()).revision;
    assert.equal((await call('/api/machine-boats/' + common[0], 'PUT',
      { service_date: '2026-11-17', boat_id: Number(otherBoat), revision:manualRevision }, admin)).status, 200);
    assert.equal(db.prepare('SELECT boat_id FROM machine_boats WHERE service_date = ? AND machine_code = ?')
      .get('2026-11-17', common[0]).boat_id, Number(otherBoat));
    assert.equal((await call('/api/machine-boats/changes?date=2026-11-17','GET',null,member)).status,403);
    const historyRes=await call('/api/machine-boats/changes?date=2026-11-17','GET',null,admin);
    assert.equal(historyRes.status,200);
    const history=await historyRes.json();
    assert.ok(history.items.some(item=>item.source==='copy'&&item.machine_code===common[0]));
    assert.ok(history.items.some(item=>item.source==='manual'&&item.new_boat==='Barca già assegnata'));
    assert.equal(history.items.every(item=>item.editor_name==='Test'),true);
    // Explicit, date-specific confirmation from the controlled machine catalog.
    const manualCode='DIB0',d='2026-12-06',confirm='/api/machine-boats/confirm-operational';
    const listManual=async(date=d)=>await (await call('/api/machine-boats?date='+date,'GET',null,admin)).json();
    assert.ok((await listManual()).availableCodes.includes(manualCode));
    assert.ok(!(await listManual()).machines.includes(manualCode));
    assert.equal((await call(confirm,'POST',{service_date:d,machine_code:manualCode},member)).status,403);
    assert.equal((await call(confirm,'POST',{service_date:d,machine_code:'DIB1'},admin)).status,409);
    assert.equal((await call(confirm,'POST',{service_date:d,machine_code:'LBF0'},admin)).status,409);
    assert.equal((await call(confirm,'POST',{service_date:d,machine_code:manualCode},admin)).status,200);
    assert.equal((await call(confirm,'POST',{service_date:d,machine_code:manualCode},admin)).status,409);
    const manualUrl='/api/machine-boats/'+manualCode+'/plan';
    const manualPlan=async()=>await (await call(manualUrl+'?date='+d,'GET',null,admin)).json();
    const addManual=async(start,id)=>{
      const p=await manualPlan();
      const result=await call(manualUrl,'PUT',{service_date:d,revision:p.revision,operation:'add',start,boat_id:Number(id),confirmed:true},admin);
      assert.equal(result.status,200,await result.clone().text());return await result.json();
    };
    assert.equal((await manualPlan()).mode,'manual');
    await addManual({kind:'initial'},boat);
    await addManual({kind:'time',time:'14:30'},otherBoat);
    await addManual({kind:'time',time:'01:05',next_day:true},boat);
    const manual=await manualPlan();
    assert.deepEqual(manual.bands.map(b=>[b.from,b.boat_id]),[[0,Number(boat)],[52200,Number(otherBoat)],[90300,Number(boat)]]);
    assert.equal(manual.options.length,0);
    assert.ok((await listManual()).machines.includes(manualCode));
    assert.ok(!(await listManual('2026-12-07')).machines.includes(manualCode));
    const noCopy=await (await call('/api/machine-boats/copy-previous?date=2026-12-07','GET',null,admin)).json();
    assert.ok(!noCopy.items.some(r=>r.machine_code===manualCode));
    assert.equal((await call(confirm,'POST',{service_date:'2026-12-07',machine_code:manualCode},admin)).status,200);
    const copyManual=await (await call('/api/machine-boats/copy-previous?date=2026-12-07','GET',null,admin)).json();
    assert.ok(copyManual.items.some(r=>r.machine_code===manualCode));
    assert.equal((await call('/api/machine-boats/copy-previous','POST',{service_date:'2026-12-07',revision:copyManual.revision},admin)).status,200);
    const copiedManual=(await listManual('2026-12-07')).plans.find(p=>p.machine===manualCode);
    assert.equal(copiedManual.bands.length,1);assert.equal(copiedManual.bands[0].boat_id,Number(boat));
    const {machinePlans,passageBoat}=await import('../src/services/machine-boat-plans.js');
    const unavailable=machinePlans(d,{available:false,serviceDate:d,trips:[]}).plans.get(manualCode);
    assert.equal(unavailable.ctx.mode,'unavailable');assert.equal(unavailable.ctx.ambiguous,true);
    assert.equal(unavailable.rows.length,2);
    assert.equal((await call(confirm,'POST',{service_date:'2030-01-01',machine_code:manualCode},admin)).status,409);
    const {machinePassageWindows}=await import('../src/services/schedule-transit.service.js');
    const state=machinePlans(d);assert.ok(!machinePassageWindows(state.schedule.trips,d).some(w=>w.machine===manualCode));
    const memberList=await (await call('/api/machine-boats?date='+d,'GET',null,member)).json();
    assert.deepEqual(memberList.availableCodes,[]);assert.ok(memberList.plans.some(p=>p.machine===manualCode&&p.bands.length===3));

    // Concessione di un cambio durante il turno, senza assegnazione iniziale,
    // correzione, rimozione, conferma o accesso allo storico nominativo.
    const {authorization}=await import('../src/services/authorization-runtime.js');
    const delegate=db.prepare("SELECT id FROM users WHERE matricola='MACHINEMEMBER'").get().id;
    for(const capability of ['assignments.change','assignments.read'])db.prepare("INSERT INTO authorization_mandates VALUES(?,'exceptions',?,'*')").run(administrator.id,capability);
    const rule=(capability,mode)=>authorization.apply(administrator.id,{targetType:'exception',targetKey:delegate,capability,scope:'*',mode,reason:'Collaudo delega assegnazioni',revision:authorization.revision()});
    rule('assignments.change','allow');
    const delegatedPlan=await (await call(manualUrl+'?date='+d,'GET',null,member)).json();
    assert.equal(delegatedPlan.permissions.change,true);assert.equal(delegatedPlan.permissions.assign,false);assert.equal(delegatedPlan.permissions.history,false);
    const delegatedInput={service_date:d,revision:delegatedPlan.revision,operation:'add',start:{kind:'time',time:'19:00'},boat_id:Number(boat),confirmed:true};
    // Verifica effettiva del motore: la fascia delle 19 è intermedia.
    assert.equal((await call('/api/machine-boats/'+manualCode+'/preview','POST',delegatedInput,member)).status,200);
    assert.equal((await call(manualUrl,'PUT',delegatedInput,member)).status,200);
    const updated=await (await call(manualUrl+'?date='+d,'GET',null,member)).json();
    assert.ok(updated.bands.some(b=>b.from===19*3600&&b.boat_id===Number(boat)));
    assert.equal((await call(manualUrl,'PUT',{...delegatedInput,revision:updated.revision,operation:'correct',target_start:19*3600,boat_id:Number(otherBoat)},member)).status,403);
    assert.equal((await call('/api/machine-boats/changes?date='+d,'GET',null,member)).status,403);
    rule('assignments.change','inherit');
    assert.equal((await call(manualUrl,'PUT',{...delegatedInput,revision:updated.revision,start:{kind:'time',time:'20:00'},boat_id:Number(otherBoat)},member)).status,403);
    rule('assignments.read','deny');
    assert.equal((await call(manualUrl+'?date='+d,'GET',null,member)).status,403);
    assert.equal((await call('/api/machine-boats?date='+d+'&compact=1','GET',null,member)).status,403);
    const dep=await (await call('/api/gtfs/departures?date='+d,'GET',null,member)).json();
    assert.ok((dep.trips||[]).every(t=>!Object.hasOwn(t,'boatBands')));
    rule('assignments.read','inherit');
    assert.equal((await call(manualUrl+'?date='+d,'GET',null,member)).status,200);
    console.log('ASSIGNMENT_DELEGATION_OK: cambio fuori ruolo, operazioni distinte, storico protetto, revoca e proiezioni orari');
    const event=db.prepare("INSERT INTO machine_assignment_events(service_date,machine_code,changed_by,source) VALUES(?,?,?,'manual')");
    for(let i=0;i<105;i++)event.run(d,'TESTSTORICO',administrator.id);
    const page1=await (await call('/api/machine-boats/changes?date='+d+'&q=TESTSTORICO','GET',null,admin)).json();
    const page2=await (await call('/api/machine-boats/changes?date='+d+'&q=TESTSTORICO&before='+page1.nextBefore,'GET',null,admin)).json();
    assert.deepEqual([page1.items.length,page2.items.length],[100,5]);assert.equal(page2.nextBefore,null);
    assert.equal(new Set([...page1.items,...page2.items].map(x=>x.id)).size,105);
    // Anche una sola modifica storica impedisce la cancellazione definitiva:
    // un ex amministratore può avere già perso la qualifica o le assegnazioni.
    const memberId=db.prepare("SELECT id FROM users WHERE matricola='MACHINEMEMBER'").get().id;
    db.prepare("INSERT INTO machine_assignment_events(service_date,machine_code,changed_by,source) VALUES('2026-11-17','LBD0',?,'manual')").run(memberId);
    const deletion=await call('/api/admin/users/'+memberId,'DELETE',null,admin);
    assert.equal(deletion.status,409);
    assert.ok(db.prepare('SELECT id FROM users WHERE id=?').get(memberId));
    const ownExport=await (await call('/api/privacy/export','GET',null,member)).json();
    assert.equal(ownExport.assignment_history.length,2);
    assert.ok(ownExport.assignment_history.some(x=>x.machine_code==='LBD0'));


  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});
