import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCpsmTable,cpsmRecoveryRows,getCpsmRecoveryRows,resetCpsmRecoveryForTest
} from '../src/services/cpsm-recovery.service.js';
import {saveMeteoObservations,getMeteoHistory} from '../src/services/meteo-history.service.js';

const now=Date.parse('2026-11-23T12:15:00Z');
const date=time=>'2026-11-23 '+time+':00'; // UTC+1 fisso, 1h avanti al now di test
const table=rows=>'<html><table>'+rows.map(values=>
  '<tr>'+values.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</table></html>';
const sg=table([
  [date('13:00'),'250','3.5','5.3','8.5','72','80'],
  [date('13:05'),'250','3.5','5.3','8.5','72','80'],
  [date('13:10'),'251','3.5','5.2','8.6','71','80']
]);
const pal=table([
  [date('13:00'),'1014.0','8.0','65','0','0'],
  [date('13:05'),'1014.0','8.0','65','0','0'],
  [date('13:10'),'1014.1','8.2','66','0','0']
]);
const punta=table([[date('13:00'),'0.43','12.0'],
  [date('13:05'),'0.45','12.0'],[date('13:10'),'0.47','12.1']]);
const mis=table([[date('13:00'),'0.47','180','2.1','3.5','0.1','0.2'],
  [date('13:05'),'0.48','182','2.1','3.5','0.1','0.2'],
  [date('13:10'),'0.49','186','2.3','3.6','0.1','0.2']]);

test('parser tabelle ufficiali: tre letture con timestamp ogni 5 minuti',()=>{
  assert.equal(parseCpsmTable(sg).length,3);
  const rows=cpsmRecoveryRows('sanGiorgio',sg,now);
  const wind=rows.filter(r=>r.metric==='vento');
  assert.equal(wind.length,3);
  assert.deepEqual(wind.map(r=>r.observedAt),[
    '2026-11-23T12:00:00.000Z','2026-11-23T12:05:00.000Z','2026-11-23T12:10:00.000Z'
  ]);
  assert.deepEqual(wind.map(r=>r.value),[12.6,12.6,12.6]);
  assert.equal(wind[0].gust,19.1);
  assert.equal(wind[0].direction,250);
  assert.equal(rows.filter(r=>r.metric==='temparia').length,3);
  assert.equal(rows.filter(r=>r.metric==='umidita').length,3);
  assert.equal(cpsmRecoveryRows('palazzo',pal,now).length,9);
  assert.equal(cpsmRecoveryRows('punta',punta,now).length,3);
  assert.equal(cpsmRecoveryRows('misericordia',mis,now).length,3);
});
test('mancanti, -999 e letture troppo vecchie non diventano misure vere',()=>{
  const html=table([
    [date('13:00'),'250','-999','5.3','8.5','72','80'],
    [date('13:05'),'250','','','-999','71','80'],
    ['2026-05-21 13:10:00','260','4.2','5.6','8.8','70','90']
  ]);
  const rows=cpsmRecoveryRows('sanGiorgio',html,now);
  assert.equal(rows.filter(r=>r.metric==='vento').length,0);
  assert.equal(rows.filter(r=>r.metric==='temparia').length,1);
  assert.equal(rows.filter(r=>r.metric==='umidita').length,2);
});
test('recupero tabella ritardata inserisce tutti i campioni veri, stesso valore non è un duplicato',()=>{
  const readings=cpsmRecoveryRows('sanGiorgio',sg,now);
  const wind=readings.filter(r=>r.metric==='vento');
  const first=saveMeteoObservations([wind[0],wind[2]],now);
  assert.ok(first.inserted>=2);
  const recovered=saveMeteoObservations(readings,now);
  assert.ok(recovered.inserted>=1);
  const third=saveMeteoObservations(readings,now);
  assert.equal(third.inserted,0);
  const points=getMeteoHistory({metric:'vento',station:'San Giorgio',hours:3,now}).points
    .filter(p=>p.time.startsWith('2026-11-23T12:0'));
  assert.deepEqual(points.map(p=>p.time),[
    '2026-11-23T12:00:00.000Z','2026-11-23T12:05:00.000Z',
    '2026-11-23T12:10:00.000Z'
  ]);
});
test('interrogazione 4 tabelle al massimo ogni 5 minuti con cache e 304',async()=>{
  resetCpsmRecoveryForTest();
  const files={Palazzo_Cavalli:pal,San_Giorgio:sg,Punta_Salute:punta,Misericordia:mis};
  let calls=0;
  const fetchFn=async(url,options)=>{
    calls++;
    const key=Object.keys(files).find(name=>url.endsWith(name+'.html'));
    assert.ok(key);
    assert.equal(options.headers['Cache-Control'],'no-cache');
    return new Response(files[key],{headers:{ETag:'"test"','Content-Type':'text/html'}});
  };
  const a=await getCpsmRecoveryRows({fetchFn,now});
  assert.equal(calls,4);
  assert.ok(a.length>15);
  const b=await getCpsmRecoveryRows({fetchFn,now:now+60_000});
  assert.equal(calls,4);
  assert.equal(b.length,a.length);
  await getCpsmRecoveryRows({fetchFn,now:now+6*60_000});
  assert.equal(calls,8);
  resetCpsmRecoveryForTest();
});
