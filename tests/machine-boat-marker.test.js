import test from 'node:test';
import assert from 'node:assert/strict';
import {markerBoatName} from '../public/js/machine-boat-display.js';
test('map marker switches vessel at the exact GTFS service-time boundary',()=>{const bands=[{from:3600,to:7200,nome:'BARCA A',verified:true},{from:7200,to:90000,nome:'BARCA B',verified:true},{from:90000,to:90600,nome:null,verified:true},{from:90600,to:91200,nome:'BARCA C',verified:false}];assert.equal(markerBoatName(bands,7199),'BARCA A');assert.equal(markerBoatName(bands,7200),'BARCA B');assert.equal(markerBoatName(bands,'24:10:00'),'BARCA B');assert.equal(markerBoatName(bands,'25:00:00'),'Non assegnata');assert.equal(markerBoatName(bands,90600),'Da verificare');assert.equal(markerBoatName([],3600),'Non assegnata');});
