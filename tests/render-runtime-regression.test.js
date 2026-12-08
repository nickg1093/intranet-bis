import test from 'node:test';
import assert from 'node:assert/strict';
import {createSourceLog} from '../src/services/source-log.js';
import {drainAndPersist} from '../src/services/graceful-shutdown.js';
test('repeated source warnings are bounded; changes and recovery remain visible',()=>{
 let time=0;const warnings=[],infos=[];
 const log=createSourceLog('Source',{now:()=>time,interval:100,warn:x=>warnings.push(x),info:x=>infos.push(x)});
 log.failure('403');time=99;log.failure('403');assert.equal(warnings.length,1);
 time=100;log.failure('403');assert.equal(warnings.length,2);
 log.failure('timeout');assert.equal(warnings.length,3);log.success();log.success();assert.equal(infos.length,1);
 log.failure('403');assert.equal(warnings.length,4);log.reset();log.success();assert.equal(infos.length,1);
});
test('normal shutdown persists only after HTTP and all collectors drain',async()=>{
 let httpDone,collectorDone,persisted=false;
 const server={close:cb=>{httpDone=cb;},closeIdleConnections(){}};
 const p=drainAndPersist(server,[()=>new Promise(r=>{collectorDone=r;})],async()=>{persisted=true;});
 await Promise.resolve();collectorDone();await Promise.resolve();assert.equal(persisted,false);
 httpDone();assert.equal(await p,true);assert.equal(persisted,true);
});
test('terminal archive conflict does not wait for blocked collectors or persist stale data',async()=>{
 let httpDone,started=false,persisted=false,forced=false;
 const controller=new AbortController();
 const server={close:cb=>{httpDone=cb;},closeIdleConnections(){},closeAllConnections(){forced=true;httpDone();}};
 const p=drainAndPersist(server,[()=>{started=true;return new Promise(()=>{});}],async()=>{persisted=true;},{conflictSignal:controller.signal,conflictGraceMs:5});
 await Promise.resolve();controller.abort();assert.equal(await p,false);
 assert.equal(started,true);assert.equal(persisted,false);assert.equal(forced,true);
});
