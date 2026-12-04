import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLaguna,createOrdinancesCollector} from '../src/services/ordinances.service.js';
const html='<h4>Ordinanze</h4><ul><li><strong>Ordinanza n. 77/2026</strong><p>Avviso lungo il canale San Cristoforo, Fondamente Nove.</p><a href="/wp-content/uploads/ordinanza-77.pdf">Visualizza Documento</a></li><li>Ordinanza n. 78/2026<p>Pesca in acque esterne.</p><a href="/wp-content/uploads/ordinanza-78.pdf">Visualizza Documento</a></li></ul>';
const response=()=>new Response(html,{headers:{'content-type':'text/html'}});
test('index selects plausible route, without claiming legal validity',()=>{
  const results=parseLaguna(html);assert.equal(results.length,1);assert.equal(results[0].number,'77/2026');assert.equal(results[0].validity,'da verificare');
});
test('rejects external PDF hosts and unrecognized listing',()=>{
  assert.throws(()=>parseLaguna('<h4>Ordinanze</h4>Ordinanza n. 1/2026 Canal Grande <a href="https://evil.example/x.pdf">PDF</a>'));
  assert.throws(()=>parseLaguna('<h1>Access denied</h1>'));
});
test('cache coalesces requests, retains previous records on failure',async()=>{
  let calls=0,now=1000,fail=false;
  const c=createOrdinancesCollector({clock:()=>now,fetchFn:async()=>{calls++;if(fail)throw Error('offline');return response()}});
  const [a,b]=await Promise.all([c.refresh(),c.refresh()]);
  assert.equal(calls,1);assert.equal(a.records.length,2);assert.equal(b.lastSuccess,1000);
  await c.refresh();assert.equal(calls,1);
  now+=16*60_000;fail=true;const stale=await c.refresh();assert.equal(stale.records.length,2);assert.equal(stale.lastSuccess,1000);assert.equal(stale.sources[0].status,'dati precedenti');
  await c.refresh();assert.equal(calls,2);
});
test('first failure is explicit, never a successful empty index',async()=>{
  const c=createOrdinancesCollector({fetchFn:async()=>new Response('blocked',{status:403})});
  const result=await c.refresh();assert.equal(result.lastSuccess,null);assert.equal(result.sources[0].status,'non disponibile');assert.equal(result.partial,true);
});
