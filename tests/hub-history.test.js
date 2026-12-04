import test from 'node:test';
import assert from 'node:assert/strict';
import {readHistory} from '../src/services/hub-history.js';
import {mergeSensors} from '../src/services/sensor-merge.js';
test('sensor reserve fills only missing, keeps direct and timestamps',()=>{const n=Date.now(),a=[{id:'a',stamp:n-100,valid:true},{id:'b',stamp:n-99999,valid:false}],b=[{id:'a',stamp:n,valid:true},{id:'b',stamp:n-500,valid:true}];const r=mergeSensors(a,b,x=>x,['a','b'],n,10000);assert.deepEqual(r.rows,[a[0],b[1]]);assert.deepEqual(r.filled,['b']);});
test('bounded history reads two pages and original timestamps',async()=>{const old=process.env.METEO_HUB_URL,ot=process.env.METEO_HUB_TOKEN;process.env.METEO_HUB_URL='https://hub.example.test';process.env.METEO_HUB_TOKEN='x'.repeat(32);let calls=0,rows=[];try{const count=await readHistory('livello',10,20,{fetchFn:async url=>{calls++;assert.ok(url.startsWith('https://hub.example.test/api/v1/history/livello'));return Response.json({feed:'livello',items:[{station:'1025',timestamp:calls===1?10:20,data:{cm:80}}],next:calls===1?{from:10,station:'1025'}:null});},onPage:x=>rows.push(...x)});assert.equal(count,2);assert.deepEqual(rows.map(x=>x.timestamp),[10,20]);}finally{if(old===undefined)delete process.env.METEO_HUB_URL;else process.env.METEO_HUB_URL=old;if(ot===undefined)delete process.env.METEO_HUB_TOKEN;else process.env.METEO_HUB_TOKEN=ot;}});

test('native CPSM and vePORTO rows produce identical physical readings via original UI adapters and shared parser',async()=>{
 const {parseCpsmData}=await import('../src/services/cpsm-meteo.service.js');
 const {parseVisibility}=await import('../src/services/visibility.service.js');
 const {parseCpsm,parseVeporto}=await import('../src/services/meteo-source-contract.js');
 const now=Date.parse('2026-07-14T10:00:00Z');
 const rows=[{ID_stazione:1039,data:'2026-07-14 10:55:00',valore:'76 gradi, 5.5 m/s, 7.6 m/s'}];
 const native=parseCpsm('vento',rows)[0],ui=parseCpsmData({vento:rows},now).categorie.vento[0];
 assert.equal(ui.velocitaKmh,native.velocita);assert.equal(ui.rafficaKmh,native.raffica);assert.equal(Date.parse(ui.ultimoDato),native.misuratoMs);
 const visibility=[{nome:'SAN SERVOLO',ultimoDato:'2026-07-14T09:55:00Z',meterDetails:[{tipo:'VISIBILIMETER',visibilita:350}]}];
 const pv=parseVeporto(visibility)[0],uv=parseVisibility(visibility,now)[0];assert.equal(pv.valore,uv.visibilita);assert.equal(pv.misuratoMs,Date.parse(uv.ultimoDato));
});
