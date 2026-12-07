import test from 'node:test';
import assert from 'node:assert/strict';
import {dateCandidates,dateMode,setPairDate,exchangePayload,restCode} from '../public/js/shift-swap-dates.js';
const row=(from,kind)=>({from,kind,code:kind==='work'?'LAA1':kind});
const own=[row('2026-12-09','rest'),row('2026-12-12','work'),row('2026-12-15','comp_rest'),row('2026-12-17','work'),row('2026-12-18','vacation'),row('2026-12-19','absence')];
const known=new Map([['2026-12-09',row('2026-12-09','work')],['2026-12-12',row('2026-12-12','comp_rest')]]);
test('Date cambio: i riposi personali sono candidati anche senza calendario del collega',()=>{
 const c=dateCandidates(own,d=>known.get(d),[],0);
 assert.deepEqual(c.incoming.map(x=>[x.from,restCode(x)]),[['2026-12-09','R'],['2026-12-15','RC']]);
 assert.deepEqual(c.outgoing.map(x=>x.from),['2026-12-12','2026-12-17']);
 assert.deepEqual(c.same.map(x=>x.from),['2026-12-17']);
 const reserved=dateCandidates(own,d=>known.get(d),[{own_date:'2026-12-12',other_date:'2026-12-09'}],1);
 assert.deepEqual(reserved.incoming.map(x=>x.from),['2026-12-15']);
 assert.deepEqual(reserved.outgoing.map(x=>x.from),['2026-12-17']);
});
test('Date cambio: selezione esplicita, data incompatibile svuotata, payload invariato',()=>{
 const c=dateCandidates(own,d=>known.get(d),[],0);
 assert.equal(dateMode('','2026-12-09','rest'),'two');
 assert.equal(dateMode('2026-12-12','2026-12-09'),'two');
 const p={mode:'two',own_date:'',other_date:'2026-12-09'};
 const next=setPairDate(p,'two','other_date','2026-12-15',c);
 assert.equal(next.pair.own_date,'');assert.equal(next.cleared,false);
 const complete=setPairDate(next.pair,'two','own_date','2026-12-12',c).pair;
 assert.deepEqual(exchangePayload([complete]),[{own_date:'2026-12-12',other_date:'2026-12-15'}]);
 const stale=setPairDate({...complete,own_date:'2026-12-18'},'two','other_date','2026-12-09',c);
 assert.equal(stale.pair.own_date,'');assert.equal(stale.cleared,true);
 assert.deepEqual(setPairDate({mode:'same'},'same','own_date','2026-12-17',c).pair,{mode:'same',own_date:'2026-12-17',other_date:'2026-12-17'});
});
