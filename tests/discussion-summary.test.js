import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiscussionSummaryClient } from '../public/js/discussion-summary.js';
test('304 riusa solo la memoria del medesimo account; invalidazione e cambio account richiedono dati nuovi',async()=>{
  const calls=[],rows=[{id:1,message_count:3}];
  const client=createDiscussionSummaryClient(async(_url,options)=>{
    calls.push(options);
    if(options.headers['If-None-Match'])return {status:304,ok:false};
    return {status:200,ok:true,json:async()=>rows,headers:{get:()=> '"tag"'}};
  });
  assert.deepEqual(await client.get(7),rows);
  assert.deepEqual(await client.get(7),rows);assert.equal(calls[1].headers['If-None-Match'],'"tag"');
  client.invalidate();await client.get(7);assert.equal(calls[2].headers['If-None-Match'],undefined);
  await client.get(8);assert.equal(calls[3].headers['If-None-Match'],undefined);
});
test('richieste simultanee condivise e invalidazione durante una richiesta non lascia dati vecchi',async()=>{
  let unblock,count=0;
  const wait=new Promise(resolve=>{unblock=resolve;});
  const client=createDiscussionSummaryClient(async()=>{
    const version=++count;if(version===1)await wait;
    return {status:200,ok:true,json:async()=>[{version}],headers:{get:()=> '"'+version+'"'}};
  });
  const first=client.get(7),other=client.get(7);
  client.invalidate();unblock();
  assert.deepEqual(await first,[{version:2}]);assert.deepEqual(await other,[{version:2}]);
  assert.equal(count,2);
});
