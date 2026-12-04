import test from 'node:test';
import assert from 'node:assert/strict';
import {declaredGroup,localDay} from '../public/js/ordinances-periods.js';
const day='2026-12-04';
test('period filter distinguishes dates, inclusive endpoints and Rome midnight',()=>{
 assert.equal(localDay(new Date('2026-12-03T23:30:00Z')),day);
 const record={declaredStart:'04/12/2026',declaredEnd:'04/12/2026'};
 assert.equal(declaredGroup(record,day),'today');
 assert.equal(declaredGroup(record,'2026-12-03'),'future');
 assert.equal(declaredGroup(record,'2026-12-05'),'past');
});
test('ambiguous and malformed periods remain unknown',()=>{
 assert.equal(declaredGroup({declaredStart:'31/02/2026',declaredEnd:'04/12/2026'},day),'unknown');
 assert.equal(declaredGroup({declaredStart:'04/12/2026'},day),'unknown');
 assert.equal(declaredGroup({previousAnalysis:{periods:[{start:day,end:day}]}},day),'unknown');
 assert.equal(declaredGroup({declaredStart:'04/12/2026',declaredEnd:'04/12/2026',analysis:{periods:[{start:day,end:'2026-12-05'}]}},day),'unknown');
 assert.equal(declaredGroup({analysis:{periods:[{start:'2026-12-01',end:'2026-12-02'},{start:'2026-12-05',end:'2026-12-06'}]}},day),'unknown');
});
