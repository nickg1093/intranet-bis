import test from 'node:test';
import assert from 'node:assert/strict';
import db from '../src/config/database.js';
import { getTideData, stopTideCollector, tideInternals } from '../src/services/tide.service.js';

test('current API does not wait for sources; concurrent refreshes keep the newest saved observation', async () => {
  const now=Date.now(), originalFetch=globalThis.fetch, originalNow=Date.now;
  const newest=new Date(now-60_000).toISOString();
  db.prepare('INSERT INTO tide_observations(observed_at,value_cm) VALUES(?,?)').run(newest,61);
  const forecast=[3,9].map((hour,index)=>({DATA_PREVISIONE:new Date(now-3_600_000).toISOString(),
    DATA_ESTREMALE:new Date(now+hour*3_600_000).toISOString(),VALORE:index ? '20':'90',TIPO_ESTREMALE:index ? 'min':'max'}));
  let release; const gate=new Promise(resolve=>{release=resolve;}); let levelRequests=0;
  globalThis.fetch=async url=>{
    if(url.includes('livello.json')) {levelRequests++;await gate;return Response.json([
      {stazione:'Punta Salute Canal Grande',data:new Date(now-5*60_000).toISOString(),valore:'0.50'},
      {stazione:'Punta Salute Canal Grande',data:new Date(now-10*60_000).toISOString(),valore:'0.40'}]);}
    if(url.includes('previsione.json')) return Response.json(forecast);
    throw Error('History blocked');
  };
  try {
    const initial=await getTideData();
    assert.equal(initial.livello_attuale,61);
    assert.equal(initial.restored,true);
    const a=getTideData({force:true}), b=getTideData({force:true});
    release();
    for(const result of await Promise.all([a,b])) {
      assert.equal(result.livello_attuale,61);
      assert.equal(result.updated_at,newest);
      assert.equal(result.forecast_available,true);
      assert.ok(result.checked_at);
    }
    assert.equal(levelRequests,1);
    Date.now=()=>now+20*60_000;
    const expired=await getTideData();
    assert.equal(expired.available,false);
    assert.equal(expired.freshness,'stale');
    assert.equal(expired.livello_attuale,61);
    await getTideData({force:true});
    const selected=tideInternals.pickCurrentReading([
      {stazione:'Punta Salute Canal Grande',data:newest,valore:'0.61'},
      {stazione:'Punta Salute Canal Grande',data:new Date(now-5*60_000).toISOString(),valore:'0.50'}],now);
    assert.equal(selected.observedAt.toISOString(),newest);
  } finally {
    release(); await stopTideCollector(); globalThis.fetch=originalFetch; Date.now=originalNow; db.close();
  }
});
