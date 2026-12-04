import test from 'node:test';
import assert from 'node:assert/strict';
import { substantiveHash, compatibleChoice } from '../src/services/privacy-policy.js';
import { parseTideTime } from '../src/services/tide-time.js';
import { createTideHttp } from '../src/services/tide-http.js';
import { withTideFreshness, mergeTideSnapshots } from '../public/js/tide-freshness.js';
import { evaluateTransit } from '../public/js/transit.js';

test('cosmetic notice changes preserve choices; substantive changes are purpose-specific', () => {
  const policy = {version:'2026-11-19.1',kind:'consent',text:'Exact purpose',notice_hash:'new',notice_version:'new'};
  const old = {...policy,version:'old-notice',notice_version:'old-notice',notice_hash:'old',title:'Old title'};
  const event = {choice:'accept',policy_hash:'legacy',policy_text:JSON.stringify(old)};
  assert.equal(compatibleChoice(event,policy),event);
  assert.equal(substantiveHash(policy),substantiveHash({...policy,title:'Rebrand',notice_hash:'different',notice_version:'deploy'}));
  assert.equal(compatibleChoice(event,{...policy,text:'New collection purpose'}),null);
  assert.equal(compatibleChoice(event,{...policy,version:'2026-12-01.1'}),null);
  for (const choice of ['deny','revoke']) assert.equal(compatibleChoice({...event,choice},policy).choice,choice);
  assert.equal(compatibleChoice({...event,policy_text:'invalid'},policy),null);
});

test('observations stay UTC+1; forecast uses Rome time, independent of host timezone', () => {
  assert.equal(parseTideTime('2026-07-01 10:00:00').toISOString(),'2026-07-01T09:00:00.000Z');
  assert.equal(parseTideTime('2026-07-01 10:00:00',true).toISOString(),'2026-07-01T08:00:00.000Z');
  assert.equal(parseTideTime('2026-01-01 10:00:00',true).toISOString(),'2026-01-01T09:00:00.000Z');
  assert.equal(parseTideTime('2026-03-29 02:30:00',true),null);
  assert.equal(parseTideTime('2026-10-25 02:30:00',true),null);
  assert.equal(parseTideTime('2026-10-25T02:30:00+02:00',true).toISOString(),'2026-10-25T00:30:00.000Z');
  assert.equal(parseTideTime('garbage'),null);
  assert.equal(parseTideTime('2026-02-30 10:00:00'),null);
});

test('freshness expires offline without new HTTP; old values never authorize transit', () => {
  const now = Date.parse('2026-11-23T10:00:00Z');
  const tide = {available:true,livello_attuale:40,updated_at:new Date(now-5*60_000).toISOString(),trend:{dir:'up'}};
  assert.equal(withTideFreshness(tide,now).freshness,'fresh');
  assert.equal(withTideFreshness(tide,now+6*60_000).freshness,'delayed');
  const stale = withTideFreshness(tide,now+11*60_000);
  assert.equal(stale.available,false);
  assert.equal(stale.freshness,'stale');
  assert.equal(stale.livello_attuale,40);
  assert.equal(stale.updated_at,tide.updated_at);
  assert.equal(stale.trend,null);
  assert.equal(evaluateTransit(tide,80,now+11*60_000),null);
  assert.equal(withTideFreshness({livello_attuale:null},now).freshness,'unavailable');
  assert.equal(withTideFreshness({...tide,updated_at:new Date(now+6*60_000).toISOString()},now).available,false);
});

const source = 'https://dati.venezia.it/feed.json';
test('a restarted API cannot erase a newer client measure or newer forecast',()=>{
  const now=Date.now();
  const previous={updated_at:new Date(now-60_000).toISOString(),livello_attuale:60,forecast_updated_at:new Date(now-3_600_000).toISOString(),punti:[]};
  const next={updated_at:null,livello_attuale:null,forecast_updated_at:new Date(now-30*60_000).toISOString(),estremi:[{valore:90}],punti:[]};
  const merged=mergeTideSnapshots(previous,next);
  assert.equal(merged.livello_attuale,60);
  assert.equal(merged.updated_at,previous.updated_at);
  assert.equal(merged.forecast_updated_at,next.forecast_updated_at);
  const reversed=mergeTideSnapshots(merged,previous);
  assert.equal(reversed.forecast_updated_at,next.forecast_updated_at);
  assert.deepEqual(reversed.estremi,next.estremi);
});
test('upstream requests deduplicate; 304 reuses bytes but revalidates the sensor timestamp', async () => {
  let calls = 0, release, stamp = 1;
  const reader = createTideHttp({readBody:r=>r.text(),fetchImpl:async (_url,options) => {
    calls++;
    if (calls === 1) { await new Promise(resolve=>{release=resolve;}); return new Response('[1]',{headers:{etag:'v1'}}); }
    assert.equal(options.headers['If-None-Match'],'v1');
    return new Response(null,{status:304});
  }});
  const validate = rows => {assert.equal(rows[0],stamp);return rows[0];};
  const a = reader(source,validate), b = reader(source,validate);
  release();
  assert.deepEqual(await Promise.all([a,b]),[1,1]);
  assert.equal(calls,1);
  assert.equal(await reader(source,validate),1);
  // A cached response cannot extend measurement freshness on a later poll.
  stamp=2;
  await assert.rejects(reader(source,validate));
});

test('HTML/errors use one official alias then bounded exponential cooldown', async () => {
  let now=1_000_000, calls=0;
  const reader = createTideHttp({now:()=>now,readBody:r=>r.text(),fetchImpl:async()=>{calls++;return new Response('<html>blocked</html>');}});
  await assert.rejects(reader(source,x=>x));
  assert.equal(calls,2);
  await assert.rejects(reader(source,x=>x));
  assert.equal(calls,2);
  now+=30_000;
  await assert.rejects(reader(source,x=>x));
  assert.equal(calls,4);
  now+=30_000;
  await assert.rejects(reader(source,x=>x));
  assert.equal(calls,4);
  now+=30_000;
  await assert.rejects(reader(source,x=>x));
  assert.equal(calls,6);
});
