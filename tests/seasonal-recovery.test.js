import test from 'node:test';
import assert from 'node:assert/strict';
import {createSeasonalGit} from '../scripts/recover-seasonal.mjs';
import {coverageIssue,successfulSeasonal} from '../src/services/continuity-policy.js';
const a='a'.repeat(40),b='b'.repeat(40);
test('publisher denies unapproved paths and concurrent publication without writes',async()=>{
 const calls=[];const git=createSeasonalGit({token:'synthetic',fetchFn:async(url,opts)=>{calls.push({url,method:opts.method});return Response.json({object:{sha:b}});}});
 await assert.rejects(git.read(a,'state/database.enc',100));
 await assert.rejects(git.ref('intranet-encrypted-data'));
 await assert.rejects(git.publish({main:a,base:b,entries:[['manifest.json',Buffer.from('{}')]]}),/cambiati/);
 assert.equal(calls.length,1);assert.equal(calls[0].method,'GET');
});
test('successful manual or push run resolves effective check but stale or failed does not',()=>{
 const now=Date.parse('2026-12-08T10:00:00Z'),run={head_branch:'main',event:'push',status:'completed',conclusion:'success',created_at:'2026-12-08T09:00:00Z'};
 assert.equal(successfulSeasonal([run],now),true);
 assert.equal(successfulSeasonal([{...run,event:'workflow_dispatch'}],now),true);
 assert.equal(successfulSeasonal([{...run,conclusion:'failure'}],now),false);
 assert.equal(successfulSeasonal([{...run,created_at:'2026-12-07T09:00:00Z'}],now),false);
});
test('coverage recognizes contiguous future feed and warns about gaps',()=>{
 const m={selections:[{from:'2026-12-01',through:'2026-12-20'}]};
 assert.equal(coverageIssue(m,'2026-12-08').id,'gtfs-expiry-15');
 assert.equal(coverageIssue({selections:[...m.selections,{from:'2026-12-21',through:'2027-04-30'}]},'2026-12-08'),null);
 assert.equal(coverageIssue({selections:[...m.selections,{from:'2026-12-22',through:'2027-04-30'}]},'2026-12-08').id,'gtfs-expiry-15');
 assert.equal(coverageIssue(m,'2026-12-21').id,'gtfs-coverage');
});

import {makeRecoveryFixture} from './fixtures/seasonal-recovery-fixture.js';
import {summerZip} from './fixtures/seasonal-feed.js';
import {digest} from '../src/services/seasonal-gtfs.js';
test('manual preview, invalid input, confirmed A-to-B and deduplication through production planner',async()=>{
 const x=await makeRecoveryFixture(),zip=Buffer.from(summerZip());
 try{
  const before=x.state();
  await assert.rejects(x.plan({zip:Buffer.from('bad'),preview:true}),/non valido/);
  assert.deepEqual(x.state(),before);
  const preview=await x.plan({zip,preview:true});
  assert.equal(preview.allowed,true);assert.equal(preview.summary.version,'QA-summer');assert.equal(preview.summary.hash,digest(zip));
  assert.equal(preview.summary.trips,6);assert.equal(preview.summary.stops,3);
  assert.deepEqual(x.state(),before);
  const result=await x.plan({zip,expected:preview.plan});
  assert.equal(result.changed,true);assert.equal(x.state().publishes,1);
  assert.equal(x.state().manifest.manualImport.feedId,digest(zip));
  assert.ok(x.state().manifest.selections.some(s=>s.feedId===digest(zip)&&s.from==='2027-05-01'));
  assert.ok(x.state().manifest.selections.some(s=>s.through==='2027-04-30'));
  await assert.rejects(x.plan({zip,expected:preview.plan}),/cambiati/);
  const again=await x.plan({zip,preview:true});assert.equal(again.changed,false);
  assert.equal((await x.plan({zip,expected:again.plan})).changed,false);assert.equal(x.state().publishes,1);
 }finally{x.dispose();}
});
test('independent source recovery: real planner accepts new feed without Actions, retains last valid feed on outage',async()=>{
 const x=await makeRecoveryFixture();
 try{
  const first=await x.plan({fetchFn:async()=>new Response(summerZip())});
  assert.equal(first.sourceFailed,false);assert.equal(x.state().publishes,1);
  const stable=x.state().manifest.selections;
  const fail=await x.plan({fetchFn:async()=>{throw Error('offline');}});
  assert.equal(fail.sourceFailed,true);assert.deepEqual(x.state().manifest.selections,stable);
  assert.equal(x.state().manifest.sourceIssue.kind,'source-or-format');
  const recovered=await x.plan({fetchFn:async()=>new Response(summerZip())});
  assert.equal(recovered.sourceFailed,false);assert.equal(x.state().manifest.sourceIssue,undefined);
  assert.deepEqual(x.state().manifest.selections,stable);
 }finally{x.dispose();}
});

test('synthetic ZIP is reproducible and deduplication uses byte identity',()=>{assert.equal(digest(summerZip()),digest(summerZip()));});
