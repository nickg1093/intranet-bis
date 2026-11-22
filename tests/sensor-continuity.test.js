import test from 'node:test';
import assert from 'node:assert/strict';
import {getCpsmData,resetCpsmForTest,cpsmHistoryRows} from '../src/services/cpsm-meteo.service.js';
import {canRetryStartup} from '../src/services/startup-retry.js';
test('recupera tutti i timestamp pubblicati e usa ETag senza inventare campioni',async()=>{
  resetCpsmForTest();const now=Date.parse('2026-11-22T12:00:00Z');let calls=0;
  const fetchFn=async(url,options)=>{
    calls++;
    if(options.headers['If-None-Match']==='"fixture"')return new Response(null,{status:304});
    const rows=url.endsWith('/vento.json')?[{ID_stazione:'1039',data:'2026-11-22 12:50:00',valore:'90 gradi, 5 m/s, 8 m/s'},
      {ID_stazione:'1039',data:'2026-11-22 12:55:00',valore:'90 gradi, 5 m/s, 8 m/s'},
      {ID_stazione:'1039',data:'2026-11-22 12:57:00',valore:'-999'}]:[];
    return new Response(JSON.stringify(rows),{headers:{ETag:'"fixture"'}});
  };
  await getCpsmData({fetchFn,now});const first=cpsmHistoryRows(now);
  assert.equal(first.length,2);assert.notEqual(first[0].observedAt,first[1].observedAt);assert.equal(first[0].value,first[1].value);
  await getCpsmData({fetchFn,now:now+61000});assert.equal(calls,10);assert.deepEqual(cpsmHistoryRows(now),first);
  resetCpsmForTest();
});
test('solo conflitti in avvio su Linux consentono tentativi limitati di ripristino',()=>{
  assert.equal(canRetryStartup({status:409},0,'linux'),true);
  assert.equal(canRetryStartup({status:409},5,'linux'),false);
  assert.equal(canRetryStartup({status:503},0,'linux'),false);
  assert.equal(canRetryStartup({status:409},0,'win32'),false);
});
