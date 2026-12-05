import test from 'node:test';
import assert from 'node:assert/strict';
import {comparisonGroups,comparisonScopes} from '../public/js/shift-swap-bundles-ui.js';

const impact=(current,proposed)=>({current,proposed,delta:Object.fromEntries(Object.keys(current).map(k=>[k,proposed[k]-current[k]]))});
const allRows=(i,items=[],all=false)=>comparisonGroups(i,items,all).flatMap(g=>g.rows);

test('comparison only shows changed available calendar values by default, preserves units and signed balances',()=>{
 const i=impact({paid_total:390,overtime:-60,meal:1,night:0,rests:1},{paid_total:445,overtime:-5,meal:0,night:0,rests:1});
 const rows=allRows(i,[{id:'meal',label:'Buoni pasto'},{id:'missing',label:'Non disponibile'}]);
 assert.deepEqual(rows.map(r=>[r.key,r.delta,r.minutes]),[['paid_total',55,true],['overtime',55,true],['meal',-1,false]]);
 assert.equal(rows[1].current,-60);
 assert.equal(rows[1].proposed,-5);
 const full=allRows(i,[{id:'meal',label:'Buoni pasto'},{id:'missing',label:'Non disponibile'}],true);
 assert.equal(full.find(r=>r.key==='night').delta,0);
 assert.equal(full.find(r=>r.key==='rests').delta,0);
 assert.ok(!full.some(r=>r.key==='missing'));
 assert.deepEqual(allRows(null),[]);
});

test('month scopes preserve opposite variations even when the exchange total is unchanged',()=>{
 const c={impact:impact({paid_total:780},{paid_total:780}),months:[
  {month:'2026-12',...impact({paid_total:3900},{paid_total:3960})},
  {month:'2027-01',...impact({paid_total:3900},{paid_total:3840})}
 ]};
 const scopes=comparisonScopes(c);
 assert.deepEqual(scopes.map(s=>s.id),['exchanges','2026-12','2027-01']);
 assert.deepEqual(allRows(scopes[0].impact),[]);
 assert.deepEqual(scopes.slice(1).map(s=>allRows(s.impact)[0].delta),[60,-60]);
 assert.deepEqual(comparisonScopes(null),[]);
});
