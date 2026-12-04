import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOffer, normalizeWanted, compatibleProfiles, wantedMatches, mutualMatch, calendarScreen, estimate, workRow } from '../src/services/shift-matching.service.js';
test('catalogo, stime e incrocio bidirezionale con prospetto valido',()=>{
 const a=normalizeOffer({kind:'work',from:'2026-12-12',code:'LAA1'},'2026-12-01'),b=normalizeOffer({kind:'work',from:'2026-12-12',code:'LAA2'},'2026-12-01');
 assert.ok(a&&b);assert.equal(estimate(b,'captain').paid_minutes,445);assert.equal(estimate(b,'captain').overtime,55);
 assert.equal(wantedMatches(a,{from:a.from,to:a.to,start:'10:00',end:'19:00',line:'Arancio'},b),true);
 assert.equal(wantedMatches(a,{from:a.from,to:a.to,end:'14:00'},b),false);
 assert.equal(mutualMatch({offer:a,wanted:{mode:'open'}},{offer:b,wanted:{mode:'open'}}),true);
 assert.equal(compatibleProfiles({professional_role:'captain',group_name:'A'},{professional_role:'sailor',group_name:'A'}),false);
 assert.equal(compatibleProfiles({professional_role:'captain',group_name:'A'},{professional_role:'captain',group_name:'B'}),false);
 assert.equal(compatibleProfiles({professional_role:'captain',group_name:'A'},{professional_role:'captain',group_name:'a'}),true);
 assert.equal(calendarScreen([{...workRow(b),id:1}],a,b).status,'conflict');
 assert.equal(calendarScreen([{...workRow(b),id:1}],a,b,[1]).status,'unknown');
 assert.equal(calendarScreen([{kind:'work',shift_date:'2026-12-11',start_time:'20:00',end_time:'03:00'}],a,b).status,'rest_warning');
});
test('ferie: periodi uguali, distinti, niente misto, date future',()=>{
 const a=normalizeOffer({kind:'vacation',from:'2027-01-03',to:'2027-01-07'},'2026-12-01'),b=normalizeOffer({kind:'vacation',from:'2027-02-01',to:'2027-02-05'},'2026-12-01');
 assert.ok(a&&b);assert.equal(wantedMatches(a,{mode:'open'},b),true);
 assert.equal(wantedMatches(a,{mode:'open'},{...b,to:'2027-02-06'}),false);
 assert.equal(wantedMatches(a,{mode:'open'},a),false);
 assert.equal(wantedMatches(a,{mode:'open'},{...b,kind:'work'}),false);
 assert.equal(normalizeWanted({mode:'same'},a),null);
 assert.equal(calendarScreen([{kind:'work',shift_date:b.from}],a,b).status,'unknown');
 assert.equal(calendarScreen([{kind:'absence',shift_date:b.from}],a,b).status,'conflict');
 assert.equal(normalizeOffer({kind:'vacation',from:'2026-12-01',to:'2026-12-02'},'2026-12-01'),null);
});
