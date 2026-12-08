import test from 'node:test';
import assert from 'node:assert/strict';
import {createManualStage} from '../src/services/seasonal-manual-stage.js';
import {digest} from '../src/services/seasonal-gtfs.js';
import {summerZip} from './fixtures/seasonal-feed.js';
test('manual stage is one-use, expires, owner-bound, and byte-bound',()=>{
 let now=0;const stage=createManualStage({clock:()=>now}),bytes=Buffer.from(summerZip()),plan={hash:digest(bytes),main:'a',base:'b'};
 try{
  const first=stage.create(1,bytes,plan);
  assert.throws(()=>stage.take(2,first.id),{status:409});
  assert.throws(()=>stage.create(2,bytes,plan),{status:409});
  const data=stage.take(1,first.id);assert.equal(digest(data.bytes),plan.hash);assert.deepEqual(data.plan,plan);
  assert.throws(()=>stage.take(1,first.id),{status:409});
  const second=stage.create(1,bytes,plan);now+=600001;
  assert.throws(()=>stage.take(1,second.id),{status:409});
  assert.throws(()=>stage.create(1,bytes,{...plan,hash:'invalid'}),{status:409});
  const third=stage.create(1,bytes,plan);stage.clear(2,third.id);stage.clear(1,third.id);
  assert.throws(()=>stage.take(1,third.id),{status:409});
 }finally{stage.dispose();}
});
