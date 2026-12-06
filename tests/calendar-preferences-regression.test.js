import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawnSync} from 'node:child_process';
import bcrypt from 'bcryptjs';
import db from '../src/config/database.js';
import app from '../src/app.js';
import {grantFixturePrivacy} from '../scripts/privacy-test-fixture.mjs';
import {policies,policyHash} from '../src/services/privacy.js';

test('CRUD transazionale, ricorrenze e preferenze account: regressioni HTTP',async t=>{
  for(const id of ['REVIEWA','REVIEWB'])db.prepare(`INSERT INTO users(matricola,nome,cognome,email,password_hash,professional_role,verified,approved_at)
    VALUES(?,'Prova','Isolata',?,?,'captain',1,CURRENT_TIMESTAMP)`).run(id,id+'@example.invalid',bcrypt.hashSync('RevisionTest!8',4));
  grantFixturePrivacy(db);
  const server=createServer(app);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const call=async(cookie,path,method='GET',body)=>{
    const response=await fetch(base+path,{method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    return {status:response.status,data:await response.json()};
  };
  const login=async matricola=>(await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({matricola,password:'RevisionTest!8'})})).headers.get('set-cookie').split(';')[0];
  const a=await login('REVIEWA'),b=await login('REVIEWB'),aSecond=await login('REVIEWA');
  const userId=db.prepare("SELECT id FROM users WHERE matricola='REVIEWA'").get().id;
  const input={shift_date:'2026-11-24',kind:'work',code:'LAA1',start_time:'22:30',end_time:'05:30',paid_minutes:390,
    note:'Nota da conservare',color:'#123456',follow_catalog:true,extras_auto:false,extras:{meal:1,cash:1}};
  const list=async(cookie=a,from='2026-11-01',to='2026-12-31')=>(await call(cookie,`/api/shifts?from=${from}&to=${to}&detail=1`)).data;
  const create=async body=>{const result=await call(a,'/api/shifts','POST',body);assert.equal(result.status,201,JSON.stringify(result.data));return result.data;};
  const removeAll=()=>db.transaction(()=>{db.prepare('DELETE FROM shift_recurrence_rules WHERE user_id=?').run(userId);db.prepare('DELETE FROM personal_shifts WHERE user_id=?').run(userId);})();
  try{
    await t.test('Ferie personali: inserimento, serie, conteggi mensile e annuale, isolamento e modifica',async()=>{
      removeAll();
      await create({...input,kind:'vacation',shift_date:'2027-02-01',interval_days:1,until:'2027-02-03'});
      const month=(await call(a,'/api/shifts?from=2027-02-01&to=2027-02-28&detail=1')).data;
      assert.equal(month.items.length,3);assert.ok(month.items.every(x=>x.kind==='vacation'&&x.code==='Ferie'&&x.paid_minutes===0));
      assert.equal(month.totals.vacation_days,3);assert.equal(month.totals.absence_days,0);assert.equal(month.totals.paid_total,0);
      assert.ok(month.daily_totals.every(x=>x.totals.vacation_days===1));
      assert.equal((await call(aSecond,'/api/shifts/annual?year=2027')).data.totals.vacation_days,3);
      assert.equal((await call(b,'/api/shifts/annual?year=2027')).data.totals.vacation_days,0);
      const first=month.items[0];
      assert.equal((await call(a,'/api/shifts/'+first.id,'PUT',{...input,shift_date:first.shift_date,kind:'absence'})).status,200);
      const changed=(await call(aSecond,'/api/shifts?from=2027-02-01&to=2027-02-28')).data;
      assert.equal(changed.totals.vacation_days,2);assert.equal(changed.totals.absence_days,1);
      assert.equal((await call(a,'/api/shifts/annual?year=2027')).data.totals.vacation_days,2);
      removeAll();
    });
    await t.test('lavoro → tutte le causali → lavoro; normalizza anche payload di client precedenti',async()=>{
      for(const kind of ['vacation','rest','comp_rest','absence','missed_rest']){
        removeAll();await create(input);const previous=(await list()).items[0];
        const result=await call(a,'/api/shifts/'+previous.id,'PUT',{...input,kind});
        assert.equal(result.status,200,JSON.stringify(result));
        const changed=(await list()).items[0];
        assert.equal(changed.kind,kind);assert.equal(changed.note,input.note);assert.equal(changed.color,input.color);
        if(kind!=='missed_rest'){assert.equal(changed.paid_minutes,0);assert.equal(changed.start_time,'00:00');assert.ok(Object.values(changed.extras).every(x=>x===0));}
        else {assert.equal(changed.start_time,'22:30');assert.equal(changed.paid_minutes,390);}
        assert.equal((await call(a,'/api/shifts/'+previous.id,'PUT',input)).status,200);
        assert.equal((await list()).items[0].kind,'work');
      }
    });
    await t.test('causali non lavorative ignorano campi lavorativi obsoleti senza perdere nota e colore',async()=>{
      removeAll();await create({...input,kind:'vacation',start_time:'invalid',end_time:null,paid_minutes:'invalid',extras:{obsolete:'invalid'}});
      const shift=(await list()).items[0];assert.equal(shift.kind,'vacation');assert.equal(shift.note,input.note);
    });
    await t.test('singolo spostato: eccezione e cancellazione non rigenerano la data di origine',async()=>{
      removeAll();await create({...input,repeat_forever:true,interval_days:2,follow_catalog:false});
      let items=(await list()).items;const first=items[0];
      assert.equal((await call(a,'/api/shifts/'+first.id,'PUT',{...input,shift_date:'2026-11-25',follow_catalog:false})).status,200);
      items=(await list()).items;assert.equal(items.some(x=>x.shift_date==='2026-11-24'),false);
      assert.equal(items.find(x=>x.id===first.id).series_id,null);
      assert.equal((await call(a,'/api/shifts/'+first.id,'DELETE')).status,200);
      assert.equal((await list()).items.some(x=>['2026-11-24','2026-11-25'].includes(x.shift_date)),false);
    });
    await t.test('modifica futura della serie mantiene eccezioni e calendario senza duplicati',async()=>{
      removeAll();await create({...input,repeat_forever:true,interval_days:2,follow_catalog:false});
      let items=(await list()).items;const first=items[0],second=items[1],third=items[2];
      await call(a,'/api/shifts/'+second.id,'DELETE');
      await call(a,'/api/shifts/'+third.id,'PUT',{...input,shift_date:third.shift_date,kind:'absence',follow_catalog:true,color:'#987654'});
      assert.equal((await call(a,'/api/shifts/'+first.id,'PUT',{...input,kind:'vacation',scope:'future'})).status,200);
      items=(await list()).items;assert.equal(items.some(x=>x.shift_date===second.shift_date),false);
      assert.equal(items.find(x=>x.id===third.id).kind,'absence');
      assert.ok(items.filter(x=>x.id!==third.id).every(x=>x.kind==='vacation'&&x.paid_minutes===0));
      assert.equal(new Set(items.map(x=>x.shift_date)).size,items.length);
      assert.ok(db.prepare('SELECT follow_catalog FROM shift_recurrence_rules WHERE until_date IS NULL AND user_id=?').all(userId).every(x=>x.follow_catalog===0));
    });
    await t.test('stesso codice aggiorna anche regole non materializzate; cancellazione non le rigenera',async()=>{
      removeAll();await create({...input,code:'LIBERO',repeat_forever:true,interval_days:3,follow_catalog:false});
      await create({...input,code:'LIBERO',shift_date:'2026-12-10',repeat_forever:true,interval_days:4,follow_catalog:false});
      const first=(await list(a,'2026-11-24','2026-11-24')).items[0];
      assert.equal((await call(a,'/api/shifts/'+first.id,'PUT',{...input,code:'LIBERO',kind:'rest',scope:'future_code'})).status,200);
      let items=(await list()).items;assert.ok(items.length>10);assert.ok(items.every(x=>x.kind==='rest'));
      const earliest=items[0];assert.equal((await call(a,'/api/shifts/'+earliest.id+'?scope=future_code','DELETE')).status,200);
      assert.equal((await list()).items.length,0);assert.equal((await list()).items.length,0);
    });
    await t.test('prospetto assente: fallimento atomico senza modificare righe, eccezioni o preferenze',async()=>{
      removeAll();await create({...input,follow_catalog:false,repeat_forever:true,interval_days:2});
      const row=(await list()).items[0];const before=JSON.stringify((await list()).items),colors=JSON.stringify((await call(a,'/api/preferences')).data.colors);
      assert.equal((await call(a,'/api/shifts/'+row.id,'PUT',{...input,code:'NONESISTE',shift_date:'2026-11-25',color:'#ff0000'})).status,400);
      assert.equal(JSON.stringify((await list()).items),before);
      assert.equal(JSON.stringify((await call(a,'/api/preferences')).data.colors),colors);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM shift_recurrence_exceptions').get().n,0);
    });
    await t.test('serie finita, cambio data vietato per bulk e isolamento account CRUD',async()=>{
      removeAll();await create({...input,follow_catalog:false,interval_days:2,until:'2026-11-28'});
      const row=(await list()).items[0];
      assert.equal((await call(b,'/api/shifts/'+row.id,'PUT',input)).status,404);
      assert.equal((await call(b,'/api/shifts/'+row.id,'DELETE')).status,404);
      assert.equal((await call(a,'/api/shifts/'+row.id,'PUT',{...input,scope:'future',shift_date:'2026-11-25'})).status,400);
      assert.equal((await call(a,'/api/shifts/'+row.id,'DELETE')).status,200);assert.equal((await list()).items.length,2);
    });
    await t.test('preferenze per codice e causale, senza modifiche retroattive e solo dopo salvataggi validi',async()=>{
      removeAll();await create({...input,follow_catalog:false,color:'#102030'});
      await create({...input,shift_date:'2026-11-25',follow_catalog:false,color:'#abcdef'});
      await create({...input,kind:'rest',color:'green'});
      const colors=(await call(a,'/api/preferences')).data.colors;
      assert.equal(colors.find(x=>x.key==='work:LAA1').color,'#abcdef');assert.equal(colors.find(x=>x.key==='kind:rest').color,'green');
      const previous=JSON.stringify(colors);
      assert.equal((await call(a,'/api/shifts','POST',{...input,color:'url(bad)'})).status,400);
      assert.equal(JSON.stringify((await call(a,'/api/preferences')).data.colors),previous);
      assert.equal((await list()).items.find(x=>x.shift_date==='2026-11-25').color,'#abcdef');
      assert.equal((await list()).items.find(x=>x.shift_date==='2026-11-24'&&x.kind==='work').color,'#102030');
      assert.deepEqual((await call(b,'/api/preferences')).data.colors,[]);
    });
    await t.test('home valida, normalizza nuovi pannelli, persiste dopo riapertura SQLite e isola gli utenti',async()=>{
      assert.equal((await call(a,'/api/preferences/home','PUT',{home_order:['tpl','turni']})).status,200);
      const result=(await call(a,'/api/preferences')).data;
      assert.deepEqual(result.home_order,['tpl','turni','marea','visibilita','flotta','orari','cambi','documenti']);
      assert.equal((await call(b,'/api/preferences')).data.home_order[0],'marea');
      assert.deepEqual((await call(aSecond,'/api/preferences')).data,result);
      const wrong=await fetch(base+'/api/preferences/home',{method:'PUT',headers:{Cookie:b,'Content-Type':'application/json','X-Preference-Account':String(userId)},body:JSON.stringify({home_order:['turni']})});
      assert.equal(wrong.status,409);
      assert.equal((await call(b,'/api/preferences')).data.home_order[0],'marea');
      assert.deepEqual((await call(aSecond,'/api/preferences')).data,result);
      for(const home_order of [['tpl','tpl'],['evil'],null,'marea'])assert.equal((await call(a,'/api/preferences/home','PUT',{home_order})).status,400);
      const child=spawnSync(process.execPath,['--input-type=module','-e',`import db from './src/config/database.js';import {userPreferences} from './src/services/user-preferences.js';console.log(JSON.stringify(userPreferences(${userId})));db.close();`],
        {cwd:process.cwd(),env:{...process.env,GITHUB_TOKEN:'',GITHUB_DATA_REPO:'',DATA_ENCRYPTION_KEY:''},encoding:'utf8'});
      assert.equal(child.status,0,child.stderr);assert.deepEqual(JSON.parse(child.stdout.trim()),result);
    });
    await t.test('gestione singola delle preferenze: validazione, isolamento e nessuna modifica retroattiva',async()=>{
      const before=(await list()).items;
      assert.equal((await call(b,'/api/preferences/colors/work%3ALAA1','PUT',{color:'#abcdef'})).status,404);
      assert.equal((await call(a,'/api/preferences/colors/work%3ALAA1','PUT',{color:'#fff'})).status,400);
      assert.equal((await call(a,'/api/preferences/colors/work%3ALAA1','PUT',{color:'#fedcba'})).status,200);
      assert.equal((await call(a,'/api/preferences')).data.colors.find(x=>x.key==='work:LAA1').color,'#fedcba');
      assert.deepEqual((await list()).items,before);
      assert.equal((await call(a,'/api/preferences/colors/work%3ALAA1','DELETE')).status,200);
      assert.equal((await call(a,'/api/preferences')).data.colors.some(x=>x.key==='work:LAA1'),false);
    });
    await t.test('export e revoca includono le preferenze; ripristino colori conserva i turni',async()=>{
      const before=(await list()).items;
      assert.equal((await call(a,'/api/privacy/export')).data.preferences.colors.length>0,true);
      assert.equal((await call(a,'/api/preferences/colors','DELETE')).status,200);
      assert.deepEqual((await list()).items,before);
      await create({...input,follow_catalog:false});
      assert.equal((await call(a,'/api/privacy','POST',{purpose:'calendar',choice:'revoke',version:policies.calendar.version,policy_hash:policyHash('calendar')})).status,200);
      assert.deepEqual((await call(a,'/api/preferences')).data.colors,[]);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM user_shift_colors WHERE user_id=?').get(userId).n,0);
      assert.equal((await call(a,'/api/preferences/colors','DELETE')).status,403);
      assert.equal((await call(a,'/api/preferences')).data.home_order[0],'tpl');
    });
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
