import test from 'node:test';
import assert from 'node:assert/strict';
import {seasonalWindow,reserveNeeded,scheduleIssues,backupDue,reconcileIssues,readScheduledRuns,SEASONAL_WORKFLOW} from '../src/services/continuity-policy.js';
const now=Date.parse('2026-12-08T07:40:00Z'),from=seasonalWindow(now);
const run=(extra={})=>({id:1,event:'schedule',run_attempt:1,head_branch:'main',status:'completed',conclusion:'success',created_at:new Date(from+60000).toISOString(),...extra});
test('reserve ignores push, dispatch, failures, yesterday and itself',()=>{
 for(const r of [run({event:'push'}),run({event:'workflow_dispatch'}),run({run_attempt:2}),run({conclusion:'failure'}),run({status:'in_progress'}),run({created_at:new Date(from-86400000).toISOString()}),run({id:42})])assert.equal(reserveNeeded([r],now,42),true);
 assert.equal(reserveNeeded([run()],now,42),false);
});
test('deadline and recovery are distinct from feed changes',()=>{
 assert.deepEqual(scheduleIssues([run()],[run()],now),[]);
 assert.deepEqual(scheduleIssues([],[],now).map(x=>x.id),['seasonal','ordinances']);
 assert.deepEqual(scheduleIssues(null,[],now).map(x=>x.id),['ordinances']);
 assert.deepEqual(scheduleIssues([],null,now).map(x=>x.id),['seasonal']);
 const a=reconcileIssues([],scheduleIssues([],[],now),now);
 assert.deepEqual(reconcileIssues(a,scheduleIssues([],[],now+60000),now+60000),a);
 assert.deepEqual(reconcileIssues(a,[],now),[]);
 assert.equal(backupDue(null,now),true);
 assert.equal(backupDue({ok:true,at:new Date(now-86400000).toISOString()},now),false);
 assert.equal(backupDue({ok:false,at:new Date(now-7*3600000).toISOString()},now),true);
});
test('API failure is not a successful schedule; restrict endpoint',async()=>{
 await assert.rejects(readScheduledRuns('other.yml'));
 await assert.rejects(readScheduledRuns(SEASONAL_WORKFLOW,{fetchFn:async()=>new Response('',{status:503})}));
 await assert.rejects(readScheduledRuns(SEASONAL_WORKFLOW,{fetchFn:async()=>Response.json({total_count:31,workflow_runs:[]})}));
});
