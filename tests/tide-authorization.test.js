import test from 'node:test';
import assert from 'node:assert/strict';
import {projectTide} from '../src/services/tide-authorization.js';
test('Marea: proiezioni separate, nessuna serie osservata al lettore del solo dato corrente',()=>{
 const tide={livello_attuale:51,updated_at:'2026-12-07T08:00:00Z',available:true,trend:{dir:'up',rate:4},punti:[{tipo:'osservazione',valore:48,time:'2026-12-07T07:00:00Z'},{tipo:'previsione',valore:64,time:'2026-12-07T12:00:00Z'}],estremi:[{valore:70}]};
 const current=projectTide(tide,{read:true,history:false});
 assert.equal(current.livello_attuale,51);assert.deepEqual(current.punti,[tide.punti[1]]);assert.equal(current.history_available,false);
 assert.deepEqual(projectTide(tide,{read:false,history:true}),{punti:[tide.punti[0]],history_available:true});
 assert.equal(projectTide(tide,{read:false,history:false}),null);
 assert.deepEqual(projectTide(tide,{read:true,history:true}),tide);
 assert.equal(tide.punti.length,2);
});
