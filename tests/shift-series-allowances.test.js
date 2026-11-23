import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import bcrypt from 'bcryptjs';
test('indennità delle serie: suggerimenti per data/qualifica, correzioni manuali e storico invariato',async()=>{
  const {default:db}=await import('../src/config/database.js');
  const {default:app}=await import('../src/app.js');
  const {grantFixturePrivacy}=await import('../scripts/privacy-test-fixture.mjs');
  for(const [matricola,profession] of [['SERIESCAP','captain'],['SERIESINS','inspector']])db.prepare(`INSERT INTO users(matricola,nome,cognome,email,password_hash,professional_role,verified,approved_at)
    VALUES(?,'Test','Serie',?,?,?,1,CURRENT_TIMESTAMP)`).run(matricola,matricola+'@example.invalid',bcrypt.hashSync('SeriesPass!8',4),profession);
  grantFixturePrivacy(db);
  const server=createServer(app);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const call=(cookie,url,method='GET',body)=>fetch(base+url,{method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const login=async matricola=>(await call('','/api/auth/login','POST',{matricola,password:'SeriesPass!8'})).headers.get('set-cookie').split(';')[0];
  try {
    const captain=await login('SERIESCAP'),inspector=await login('SERIESINS');
    const input={shift_date:'2026-11-23',kind:'work',code:'LAA1',start_time:'06:00',end_time:'12:30',paid_minutes:390,
      interval_days:2,until:'2026-11-27',extras_auto:true,extras:{agent10:0,agent15:0,cash:0,meal:0}};
    assert.equal((await call(captain,'/api/shifts','POST',input)).status,201);
    const manual={agent10:1,agent15:0,cash:1,meal:0};
    assert.equal((await call(captain,'/api/shifts','POST',{...input,shift_date:'2026-11-24',until:'2026-11-28',extras_auto:false,extras:manual})).status,201);
    let result=await (await call(captain,'/api/shifts?from=2026-11-23&to=2026-11-28')).json();
    for(const item of result.items){
      if(item.extras_auto){assert.equal(item.extras.agent15,1);assert.equal(item.extras.cash,1);assert.equal(item.extras.meal,1);}
      else assert.deepEqual(item.extras,manual);
    }
    const recorded=result.items.map(item=>({date:item.shift_date,extras:item.extras}));
    assert.equal((await call(inspector,'/api/shifts','POST',{...input,interval_days:'',until:input.shift_date})).status,201);
    const inspectorItems=await (await call(inspector,'/api/shifts?from=2026-11-23&to=2026-11-28')).json();
    assert.equal(inspectorItems.items[0].extras.agent15,0);assert.equal(inspectorItems.items[0].extras.cash,1);
    assert.equal((await call(captain,'/api/shifts','POST',{...input,shift_date:'2026-12-01',until:'2026-12-01',repeat_forever:true,follow_catalog:true,interval_days:4})).status,201);
    const future=await (await call(captain,'/api/shifts?from=2026-12-01&to=2026-12-09')).json();
    assert.equal(future.items.length,3);assert.ok(future.items.every(item=>item.extras_auto&&item.extras.agent15&&item.extras.cash));
    result=await (await call(captain,'/api/shifts?from=2026-11-23&to=2026-11-28')).json();
    assert.deepEqual(result.items.map(item=>({date:item.shift_date,extras:item.extras})),recorded);
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
