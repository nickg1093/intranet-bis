import test from 'node:test';
import assert from 'node:assert/strict';
import {parseActvTide,createActvTideReader} from '../src/services/actv-tide.service.js';
const now=Date.parse('2026-12-01T18:00:00Z');
export const widget = '<section id="block-actv-tide-actv-tide"><h3>Servizio marea</h3>Livello attuale 30cm 22:10 5.0cm down 05:45 65.0cm up 12:50 10.0cm down 17:40 30.0cm up Previsione di marea effettuata alle ore 18:25 del 01/12/2026. Valore riferito allo zero mareografico di Punta Salute Canal Grande.</section>';
test('ACTV preserves issue and midnight rollover; consultation never has an observation timestamp',()=>{
  const parsed=parseActvTide(widget,now);
  assert.equal(parsed.level,30);
  assert.equal(parsed.observedAt,undefined);
  assert.equal(parsed.rows[0].DATA_ESTREMALE,'2026-12-01T21:10:00.000Z');
  assert.equal(parsed.rows[1].DATA_ESTREMALE,'2026-12-02T04:45:00.000Z');
  assert.equal(parsed.rows[0].DATA_PREVISIONE,'2026-12-01T17:25:00.000Z');
  assert.ok(parsed.rows.every(p=>p.FORECAST_SOURCE==='actv'));
  for(const body of ['<html>blocked</html>',widget.replace('Punta Salute','altro riferimento'),widget.replace('01/12/2026','30/02/2026')])assert.throws(()=>parseActvTide(body,now));
  assert.throws(()=>parseActvTide(widget,now+25*3_600_000));
});
test('ACTV deduplicates reads, retains consultation time and retries after failure',async()=>{
  let time=now,calls=0,mode='ok';
  const reader=createActvTideReader({now:()=>time,readBody:r=>r.text(),fetchFn:async(_url,options)=>{
    calls++;assert.equal(options.redirect,'error');
    if(mode==='blocked')return new Response(null,{status:403});
    return new Response(widget);
  }});
  const [a,b]=await Promise.all([reader(),reader()]);assert.equal(calls,1);assert.deepEqual(a,b);
  time+=60000;assert.equal((await reader()).checkedAt,a.checkedAt);assert.equal(calls,1);
  time+=120000;mode='blocked';await assert.rejects(reader());await assert.rejects(reader());assert.equal(calls,2);
  time+=120000;mode='ok';assert.ok(await reader());assert.equal(calls,3);
});
