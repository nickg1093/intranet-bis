import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import db from '../src/config/database.js';
import {mergeTideSnapshots} from '../public/js/tide-freshness.js';
import {evaluateTransit} from '../public/js/transit.js';
import {tideCategory} from '../public/js/tide-category.js';

test('CPSM reference → ACTV consultation → ISPRA → CPSM recovery; history and ACTV forecast survive restart',async()=>{
  const originalFetch=globalThis.fetch, originalNow=Date.now;
  let now=Date.parse('2026-12-01T18:00:00Z'), mode='primary',actvCalls=0,ispraCalls=0;
  Date.now=()=>now;
  const {getTideData,stopTideCollector,tideInternals}=await import('../src/services/tide.service.js');
  const forecasts=()=>[2,8].map((h,i)=>({DATA_PREVISIONE:new Date(now-3600000).toISOString(),DATA_ESTREMALE:new Date(now+h*3600000).toISOString(),VALORE:i?20:70,TIPO_ESTREMALE:i?'min':'max'}));
  const html='<section id="block-actv-tide-actv-tide">Livello attuale 30cm 22:10 5cm down 05:45 65cm up 12:50 10cm down 17:40 30cm up Previsione di marea effettuata alle ore 18:25 del 01/12/2026. Valore riferito allo zero mareografico di Punta Salute Canal Grande.</section>';
  globalThis.fetch=async url=>{
    if(url.includes('livello.json') && ['primary','recovered'].includes(mode))return Response.json([
      {stazione:'Punta Salute Canale Giudecca',data:new Date(now).toISOString(),valore:'0.62'},
      {stazione:'Punta Salute Canal Grande',data:new Date(now-60000).toISOString(),valore:mode==='primary'?'0.61':'0.63'}]);
    if(url.includes('previsione.json') && ['primary','recovered'].includes(mode))return Response.json(forecasts());
    if(url.includes('actv.avmspa.it')){actvCalls++;return mode==='actv'?new Response(html):new Response(null,{status:503});}
    if(url.includes('isprambiente')){
      ispraCalls++;
      const stamp=new Date(now-60000+3600000).toISOString();
      return new Response(`<marker id="129"><instrument type="Marea"><value datetime="${stamp.slice(8,10)}/${stamp.slice(5,7)}/${stamp.slice(0,4)} ${stamp.slice(11,19)}">55</value></instrument></marker>`);
    }
    return new Response(null,{status:403});
  };
  let directory;
  try{
    const first=await getTideData({force:true});assert.equal(first.livello_attuale,61);assert.equal(actvCalls,0);assert.equal(ispraCalls,0);
    now+=20*60000;mode='actv';
    const fallback=await getTideData({force:true});
    assert.equal(fallback.livello_attuale,30);assert.equal(fallback.consulted,true);assert.equal(fallback.updated_at,fallback.consulted_at);assert.equal(fallback.measurement_at,null);assert.equal(fallback.available,true);assert.equal(fallback.trend.dir,'down');
    assert.equal(fallback.forecast_source,'actv');assert.equal(fallback.forecast_available,true);assert.equal(actvCalls,1);assert.equal(ispraCalls,0);
    assert.equal(mergeTideSnapshots(first,fallback).livello_attuale,30);
    assert.equal(tideCategory(fallback.livello_attuale).css,tideCategory(30).css);
    assert.equal(evaluateTransit(fallback,80,now).allowed,true);
    assert.equal(evaluateTransit(fallback,20,now).allowed,false);
    assert.equal(evaluateTransit(fallback,80,now+16*60000),null);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM tide_observations WHERE value_cm=30').get().n,1);
    assert.ok(fallback.punti.some(p=>p.tipo==='osservazione'&&p.valore===30&&p.acquisito&&p.fonte==='actv'));
    const duplicate=await getTideData({force:true});
    assert.equal(duplicate.consulted_at,fallback.consulted_at);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM tide_observations WHERE value_cm=30').get().n,1);
    directory=await mkdtemp(path.join(os.tmpdir(),'ali-hierarchy-'));const snapshot=path.join(directory,'restart.sqlite');await db.backup(snapshot);
    const script=`globalThis.fetch=()=>{throw Error('Network forbidden');};const {readStoredTideData}=await import('./src/services/tide.service.js');console.log(JSON.stringify(readStoredTideData(${now})));`;
    const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:15000,env:{...process.env,DB_PATH:snapshot,GITHUB_TOKEN:'',GITHUB_DATA_REPO:''}});
    assert.equal(child.status,0,child.stderr);const restored=JSON.parse(child.stdout);
    assert.equal(restored.livello_attuale,30);assert.equal(restored.updated_at,fallback.updated_at);assert.equal(restored.forecast_source,'actv');assert.equal(restored.restored,true);
    assert.equal(restored.consulted,true);assert.equal(restored.measurement_at,null);
    assert.ok(restored.punti.some(p=>p.tipo==='osservazione'&&p.valore===30&&p.acquisito&&p.fonte==='actv'));
    assert.ok(restored.punti.some(p=>p.tipo==='osservazione'&&p.valore===61));
    assert.ok(restored.punti.some(p=>p.tipo==='previsione'));
    now+=20*60000;mode='ispra';const lastReserve=await getTideData({force:true});assert.equal(lastReserve.livello_attuale,55);assert.match(lastReserve.source,/ISPRA/);assert.equal(lastReserve.available,true);
    now+=20*60000;mode='recovered';const recovered=await getTideData({force:true});assert.equal(recovered.livello_attuale,63);assert.equal(recovered.forecast_source,'cpsm-json');assert.equal(recovered.consulted,false);
    assert.equal(mergeTideSnapshots(fallback,recovered).livello_attuale,63);
    const chart=tideInternals.makePoints({observedAt:new Date(now),level:63},tideInternals.parseForecast(forecasts(),now),now);
    for(const extreme of tideInternals.parseForecast(forecasts(),now))assert.ok(chart.points.some(p=>+p.time===+extreme.time&&p.valore===extreme.value));
  }finally{await stopTideCollector();globalThis.fetch=originalFetch;Date.now=originalNow;db.close();if(directory)await rm(directory,{recursive:true,force:true});}
});
