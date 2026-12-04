import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOffer, normalizeWanted, compatibleProfiles, wantedMatches, mutualMatch, calendarScreen, estimate, exchangeComparison, workRow, interval, safetyInterval, romeInstants } from '../src/services/shift-matching.service.js';
test('catalogo, stime e incrocio bidirezionale con prospetto valido',()=>{
 const a=normalizeOffer({kind:'work',from:'2026-12-12',code:'LAA1'},'2026-12-01'),b=normalizeOffer({kind:'work',from:'2026-12-12',code:'LAA2'},'2026-12-01');
 assert.ok(a&&b);assert.equal(estimate(b,'captain').paid_minutes,445);assert.equal(estimate(b,'captain').overtime,55);
 assert.equal(wantedMatches(a,{mode:'same',from:a.from,to:a.to,start:'10:00',end:'19:00',line:'Arancio'},b),true);
 assert.equal(wantedMatches(a,{mode:'same',from:a.from,to:a.to,end:'14:00'},b),false);
 assert.equal(wantedMatches(a,{mode:'same',code:'LAA2'},b),true);assert.equal(wantedMatches(a,{mode:'same',code:'LAA3'},b),false);assert.equal(wantedMatches(a,{mode:'same',band:'morning'},b),true);assert.equal(wantedMatches(a,{mode:'same',band:'evening'},b),false);
 assert.equal(mutualMatch({offer:a,wanted:{mode:'same'}},{offer:b,wanted:{mode:'same'}}),true);
 assert.equal(compatibleProfiles({professional_role:'captain',group_name:'A'},{professional_role:'sailor',group_name:'A'}),false);
 assert.equal(compatibleProfiles({professional_role:'captain',group_name:'A'},{professional_role:'captain',group_name:'B'}),true);
 assert.equal(compatibleProfiles({professional_role:'sailor'},{professional_role:'sailor'}),true);
 assert.equal(compatibleProfiles({professional_role:'inspector'},{professional_role:'inspector'}),false);
 const rest=normalizeWanted({mode:'rest',rest_dates:['2026-12-16','2026-12-14']},a,'2026-12-01');assert.deepEqual(rest.rest_dates,['2026-12-14','2026-12-16']);
 assert.equal(wantedMatches(a,rest,{...b,from:'2026-12-15',to:'2026-12-15'}),false);assert.equal(wantedMatches(a,rest,{...b,from:'2026-12-16',to:'2026-12-16'}),true);
 assert.equal(normalizeWanted({mode:'rest',rest_dates:[a.from,'2026-12-16']},a,'2026-12-01'),null);
 assert.equal(compatibleProfiles({professional_role:'captain',group_name:'A'},{professional_role:'captain',group_name:'a'}),true);
 assert.equal(calendarScreen([{...workRow(b),id:1}],a,b).status,'conflict');
 assert.equal(calendarScreen([{...workRow(b),id:1}],a,b,[1]).status,'unknown');
 assert.equal(calendarScreen([{kind:'work',shift_date:'2026-12-11',start_time:'20:00',end_time:'03:00'}],a,b).status,'rest_warning');
 const overnight={...b,start_time:'18:00',end_time:'00:20'};
 assert.equal(calendarScreen([{kind:'vacation',shift_date:'2026-12-13'}],a,overnight).status,'conflict');
 assert.equal(calendarScreen([{kind:'absence',shift_date:'2026-12-13'}],a,overnight).status,'conflict');
 assert.equal(calendarScreen([{kind:'absence',shift_date:'2026-12-14'}],a,overnight).status,'unknown');
});
test('ferie escluse da ogni scambio, anche con periodo assegnato',()=>{
 const a={kind:'vacation',from:'2027-01-03',to:'2027-01-07',period_id:'M1',assigned:true};
 assert.equal(normalizeOffer(a,'2026-12-01'),null);
 assert.equal(normalizeWanted({mode:'open'},a),null);
 assert.equal(wantedMatches(a,{mode:'open'},a),false);
 assert.equal(calendarScreen([],a,a).status,'conflict');
});

test('Europe/Rome: elapsed rest, spring gaps and repeated autumn hours',()=>{
 const spring={kind:'work',shift_date:'2027-03-28',start_time:'01:30',end_time:'03:30'};
 assert.equal(interval(spring)[1]-interval(spring)[0],120);
 assert.equal(safetyInterval(spring)[1]-safetyInterval(spring)[0],60);
 assert.deepEqual(romeInstants('2027-03-28','02:30'),[]);
 assert.equal(safetyInterval({...spring,start_time:'02:30'}),null);
 const autumn={...spring,shift_date:'2027-10-31'};
 assert.equal(safetyInterval(autumn)[1]-safetyInterval(autumn)[0],180);
 const repeated=romeInstants('2027-10-31','02:30');assert.equal(repeated.length,2);repeated.pop();assert.equal(romeInstants('2027-10-31','02:30').length,2,'caller cannot mutate cached instants');
 const offered={kind:'work',from:'2027-03-28',to:'2027-03-28',start_time:'08:00',end_time:'14:30'};
 const incoming={...offered,start_time:'07:00',end_time:'13:30'};
 assert.equal(calendarScreen([{kind:'work',shift_date:'2027-03-27',start_time:'14:00',end_time:'20:00'}],offered,incoming).status,'rest_warning');
 const fall={...incoming,from:'2027-10-31',to:'2027-10-31'};
 assert.equal(calendarScreen([{kind:'work',shift_date:'2027-10-30',start_time:'14:00',end_time:'21:00'}],{...offered,from:fall.from},fall).status,'unknown');
 assert.equal(calendarScreen([{kind:'work',shift_date:'2027-10-31',start_time:'00:30',end_time:'02:30'}],{...offered,from:fall.from},{...fall,start_time:'13:15',end_time:'19:45'}).status,'rest_warning');
 assert.equal(calendarScreen([],offered,{...incoming,start_time:'02:30'}).status,'rest_warning');
});

test('cambio RC: conserva il diritto individuale, calcola saldo e spostamento fra mesi',()=>{
 const a={kind:'work',from:'2026-12-31',to:'2026-12-31',code:'TEST',start_time:'22:00',end_time:'06:00',paid_minutes:450,outside_catalog:true};
 const b={kind:'work',from:'2027-01-01',to:'2027-01-01',code:'TEST',start_time:'04:00',end_time:'10:00',paid_minutes:360,outside_catalog:true};
 const wanted=normalizeWanted({mode:'rest',from:b.from,comp_rest_dates:[b.from]},a,'2026-12-01');
 assert.deepEqual(wanted.comp_rest_dates,[b.from]);
 assert.equal(normalizeWanted({mode:'rest',from:b.from,comp_rest_dates:[a.from]},a,'2026-12-01'),null);
 const c=exchangeComparison(a,b,'captain',{own:'comp_rest',other:'rest'});
 assert.equal(c.impact.current.compensatory,390);assert.equal(c.impact.proposed.compensatory,390);
 assert.equal(c.impact.current.overtime_gross,60);assert.equal(c.impact.proposed.shortfall,30);
 assert.equal(c.impact.current.overtime_ferial,-330);assert.equal(c.impact.proposed.overtime_ferial,-420);
 assert.equal(c.impact.delta.overtime,-90);assert.equal(c.impact.delta.paid_total,-90);
 assert.equal(c.impact.current.night,420);assert.equal(c.impact.proposed.night,60);
 assert.equal(c.impact.proposed.festive_night,60);assert.equal(c.impact.proposed.festive_work,360);
 assert.equal(c.impact.current.holiday_not_enjoyed,1);
 assert.equal(c.months[0].delta.compensatory,390);assert.equal(c.months[1].delta.compensatory,-390);
 const d=exchangeComparison(b,a,'captain',{own:'rest',other:'comp_rest'});
 assert.equal(d.impact.current.compensatory,0);assert.equal(d.impact.proposed.compensatory,0);assert.equal(d.impact.delta.overtime,90);
 const c2=exchangeComparison(a,{...b,from:a.from,to:a.to},'captain');
 assert.equal(c2.impact.current.compensatory,0);assert.equal(c2.rest,undefined);
 assert.equal(calendarScreen([{kind:'comp_rest',shift_date:b.from}],a,b).status,'unknown');
 assert.equal(calendarScreen([{kind:'vacation',shift_date:b.from}],a,b).status,'conflict');
});

test('orari personalizzati: confini inclusivi, matching reciproco e fine oltre mezzanotte',()=>{
 const a=normalizeOffer({kind:'work',from:'2026-12-12',code:'LAA1'},'2026-12-01');
 const b=normalizeOffer({kind:'work',from:'2026-12-12',code:'LAA2'},'2026-12-01');
 const w=normalizeWanted({mode:'same',start:'08:00',start_before:'10:15',end:'19:00'},a,'2026-12-01');
 assert.ok(w);assert.equal(wantedMatches(a,w,b),true);assert.equal(wantedMatches(a,w,{...b,start_time:'10:16'}),false);assert.equal(wantedMatches(a,w,{...b,end_time:'19:01'}),false);assert.equal(wantedMatches(a,w,{...b,end_time:'01:00'}),false);
 assert.equal(normalizeWanted({mode:'same',start:'12:00',start_before:'10:00'},a,'2026-12-01'),null);assert.equal(normalizeWanted({mode:'same',start_before:'24:00'},a,'2026-12-01'),null);
 assert.equal(wantedMatches(a,{mode:'same',start:'18:00'}, {...b,start_time:'18:00',end_time:'01:00'}),true);
 assert.equal(mutualMatch({offer:a,wanted:w},{offer:b,wanted:{mode:'same',start:'12:00'}}),false);
});
