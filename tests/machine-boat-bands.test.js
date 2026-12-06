import test from 'node:test';
import assert from 'node:assert/strict';
import {machineContext,resolveAnchor,bandsFor,sliceBands,boatForInterval,serviceSeconds,manualContext,anchorValid} from '../src/services/machine-boat-bands.js';
const stop=(name,time,sequence)=>({name,time,sequence,stopId:name});
const trip=(id,stops)=>({id,machineShift:'X1',routeId:'B',origin:stops[0].name,destination:stops.at(-1).name,stops:stops.slice(0,-1),terminus:stops.at(-1)});
const a=trip('a',[stop('Venezia','23:40:00',1),stop('Pontile','23:55:00',2),stop('Aeroporto','24:20:00',3)]);
const b=trip('b',[stop('Aeroporto','24:30:00',1),stop('Pontile','24:45:00',2),stop('Venezia','25:05:00',3)]);
const schedule={trips:[a,b]};
const start={boat_id:102,nome:'102',soglia_tronchetto:70};
const context=()=>machineContext(schedule,'X1');
const row=(ctx,anchor,id)=>{const x=resolveAnchor(anchor,ctx);assert.ok(!x.error,x.error);return {...x,boat_id:id,nome:id?String(id):null,soglia_tronchetto:id===107?90:70};};
test('boundaries are exact GTFS seconds, preserve midnight and reject silent relocation',()=>{
 const ctx=context();assert.equal(ctx.from,serviceSeconds('23:40'));assert.equal(ctx.to,serviceSeconds('25:05'));
 assert.equal(resolveAnchor({kind:'time',time:'00:05',next_day:true},ctx).status,400);
 assert.equal(resolveAnchor({kind:'time',time:'00:25',next_day:true},ctx).status,400);
 assert.equal(resolveAnchor({kind:'stop',trip_id:'b',stop_sequence:2},ctx).status,400);
 const manual=manualContext();assert.equal(resolveAnchor({kind:'time',time:'00:25',next_day:true},manual).second,87900);
 assert.equal(resolveAnchor({kind:'departure',trip_id:'b',stop_sequence:1},manual).status,400);
 assert.equal(resolveAnchor({kind:'departure',trip_id:'x',stop_sequence:1},ctx).status,409);
});
test('multiple changes, half-open intervals, gaps, reanchoring and boat thresholds',()=>{
 const ctx=context(),first={anchor_kind:'stop',trip_id:'a',stop_sequence:2,stop_id:'Pontile',anchor_time:'23:55:00',from_second:86100,boat_id:107,nome:'107',soglia_tronchetto:90},second=row(ctx,{kind:'departure',trip_id:'b',stop_sequence:1},110);
 assert.ok(anchorValid(first,ctx));
 const bands=bandsFor(ctx,start,[second,first]);assert.deepEqual(bands.map(b=>[b.from,b.to,b.boat_id]),[[85200,86100,102],[86100,88200,107],[88200,90300,110]]);
 assert.equal(boatForInterval(bands,85200,86100).soglia_tronchetto,70);
 assert.equal(boatForInterval(bands,86100,87000).soglia_tronchetto,90);
 assert.equal(boatForInterval(bands,86099,86101),null);
 const gap=bandsFor(ctx,start,[{...first,boat_id:null,nome:null},second]);assert.equal(boatForInterval(gap,86100,87000),null);assert.equal(boatForInterval(gap,88200,89000).boat_id,110);
 assert.equal(bandsFor(ctx,null,[first])[0].boat_id,null);
 assert.equal(bandsFor(ctx,start,[{...first,trip_id:'changed'},second])[1].verified,false);
 assert.equal(sliceBands(bands,85000,85400)[0].boat_id,null);
 const initial=row(ctx,{kind:'departure',trip_id:'a',stop_sequence:1},107);
 assert.equal(bandsFor(ctx,null,[initial])[0].boat_id,107);
});

test('manual service has ordered changes across midnight but no GTFS or invented duration',()=>{const ctx=manualContext();const a=row(ctx,{kind:'time',time:'14:30'},107),b=row(ctx,{kind:'time',time:'01:05',next_day:true},110);const bands=bandsFor(ctx,start,[a,b]);assert.equal(boatForInterval(bands,14*3600,52200).boat_id,102);assert.equal(boatForInterval(bands,52200,23*3600).boat_id,107);assert.equal(boatForInterval(bands,90300,90400).boat_id,110);assert.equal(ctx.trips.length,0);assert.equal(resolveAnchor({kind:'time',time:'25:00'},ctx).status,400);});
