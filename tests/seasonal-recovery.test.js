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
