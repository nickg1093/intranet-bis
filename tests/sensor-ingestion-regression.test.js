import test from 'node:test';
import assert from 'node:assert/strict';
import {getMetarVisibility,resetMetarForTest,metarHistoryRows,LIPZ_STATION} from '../src/services/metar-visibility.service.js';
import {getVisibility,resetVisibilityForTest,visibilityHistoryRows,parseVisibility} from '../src/services/visibility.service.js';
import {collectMeteoHistory,getMeteoHistory,saveMeteoObservations} from '../src/services/meteo-history.service.js';
import {getMeteoSnapshot} from '../src/services/meteo-snapshot.service.js';
import db from '../src/config/database.js';
import {saveJsonTideHistory} from '../src/services/tide.service.js';
const now=Date.now(),stamp=delta=>new Date(now-delta*60000).toISOString();
test('METAR recupera tutte le osservazioni disponibili, incluse misure uguali e fuori ordine',async()=>{
  resetMetarForTest();
  const rows=[2,80,5,5].map(minutes=>({icaoId:'LIPZ',obsTime:(now-minutes*60000)/1000,rawOb:'LIPZ 241200Z 09010KT 9999'}));
  await getMetarVisibility({now,fetchFn:async url=>{assert.match(url,/hours=48/);return new Response(JSON.stringify(rows));}});
  const readings=metarHistoryRows(now);assert.equal(readings.length,8);
  saveMeteoObservations(readings,now);
  const history=getMeteoHistory({metric:'visibilita',station:LIPZ_STATION,hours:3,now});
  assert.equal(history.points.length,3);assert.ok(history.points.every(x=>x.lowerBound));
  resetMetarForTest();
});
test('vePORTO sceglie il timestamp più recente e salva lo storico pubblicato anche se ormai obsoleto',async()=>{
  resetVisibilityForTest();
  const rows=[80,5,2].map(minutes=>({nome:'SAN SERVOLO',ultimoDato:stamp(minutes),meterDetails:[{tipo:'VISIBILIMETER',visibilita:500}]}));
  assert.equal(parseVisibility(rows,now)[0].ultimoDato,stamp(2));
  assert.equal(parseVisibility([{...rows[0],ultimoDato:'invalid'},...rows],now)[0].ultimoDato,stamp(2));
  const token='e30.'+Buffer.from(JSON.stringify({exp:Math.floor(now/1000)+1000})).toString('base64url')+'.fixture';
  await getVisibility({now,enabled:true,fetchFn:async url=>url.endsWith('/auth')?new Response('{}',{headers:{Authorization:'Bearer '+token}}):new Response(JSON.stringify(rows))});
  assert.equal(visibilityHistoryRows(now).length,3);
  saveMeteoObservations(visibilityHistoryRows(now),now);
  assert.equal(getMeteoHistory({metric:'visibilita',station:'San Servolo',hours:3,now}).points.length,3);
  resetVisibilityForTest();
});
test('METAR HTTP 304 mantiene i timestamp originali e non rinnova la freschezza delle misure',async()=>{
  resetMetarForTest();let calls=0;
  const fetchFn=async(_url,options)=>{
    calls++;if(calls>1){assert.equal(options.headers['If-None-Match'],'"metar-test"');return new Response(null,{status:304});}
    return new Response(JSON.stringify([{icaoId:'LIPZ',obsTime:(now-2*60000)/1000,rawOb:'LIPZ 241200Z 09010KT 9999'}]),{headers:{ETag:'"metar-test"'}});
  };
  const initial=await getMetarVisibility({now,fetchFn});
  const later=await getMetarVisibility({now:now+110*60000,fetchFn});
  assert.equal(later.stazioni[0].ultimoDato,initial.stazioni[0].ultimoDato);assert.equal(later.stazioni[0].stale,true);assert.equal(calls,2);
  resetMetarForTest();
});
test('vePORTO rinnova autenticazione dopo 401, distingue errore di controllo e anzianità del campione',async()=>{
  resetVisibilityForTest();let auth=0,downloads=0;
  const token='e30.'+Buffer.from(JSON.stringify({exp:Math.floor(now/1000)+1000})).toString('base64url')+'.fixture';
  const fetchFn=async url=>{
    if(url.endsWith('/auth')){auth++;return new Response('{}',{headers:{Authorization:'Bearer '+token}});}
    downloads++;if(downloads===1)return new Response(null,{status:401});
    return new Response(JSON.stringify([{nome:'SAN SERVOLO',ultimoDato:stamp(2),meterDetails:[{tipo:'VISIBILIMETER',visibilita:500}]}]));
  };
  const initial=await getVisibility({now,enabled:true,fetchFn});assert.equal(auth,2);assert.equal(downloads,2);assert.equal(initial.available,true);
  const failure=await getVisibility({now:now+61000,enabled:true,fetchFn:async()=>{throw Error('simulated timeout');}});
  assert.equal(failure.last_check_ok,false);assert.equal(failure.stazioni[0].ultimoDato,stamp(2));assert.equal(failure.stazioni[0].stale,false);
  resetVisibilityForTest();
});
test('primo controllo vePORTO fallito: orario e indisponibilità sono espliciti anche senza campioni salvati',async()=>{
  resetVisibilityForTest();
  const result=await getVisibility({now,enabled:true,fetchFn:async()=>{throw Error('simulated first-check timeout');}});
  assert.equal(result.checked_at,new Date(now).toISOString());assert.equal(result.last_check_ok,false);
  assert.equal(result.available,false);assert.equal(result.updatedAt,null);assert.deepEqual(result.stazioni,[]);
  resetVisibilityForTest();
});
test('una fonte lenta o fallita non ritarda il salvataggio delle altre; raccolte concorrenti condivise',async()=>{
  let release;const delayed=new Promise(resolve=>{release=resolve;});
  let calls=0;
  const sources={visibility:async()=>{await delayed;throw Error('simulated timeout');},cpsm:async()=>{calls++;return {categorie:{pressione:[{nome:'QA isolata',valore:1010,ultimoDato:stamp(1)}]}};},metar:async()=>({stazioni:[]})};
  const first=collectMeteoHistory(now,sources),second=collectMeteoHistory(now,sources);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(getMeteoHistory({metric:'pressione',station:'QA isolata',hours:3,now}).points.length,1);
  release();await Promise.all([first,second]);assert.equal(calls,1);
});
test('snapshot immediatamente coerente con SQLite dopo una nuova acquisizione durante la TTL',async()=>{
  const oldFetch=globalThis.fetch;globalThis.fetch=async()=>{throw Error('sources disabled in isolated regression');};
  try{
    const source='cpsm',metric='pressione',station='QA snapshot';
    saveMeteoObservations([{source,metric,station,observedAt:stamp(3),value:1011}],now);
    await getMeteoSnapshot();
    saveMeteoObservations([{source,metric,station,observedAt:stamp(1),value:1012}],now);
    const snapshot=await getMeteoSnapshot();
    assert.equal(snapshot.cpsm.categorie.pressione.find(x=>x.nome===station).valore,1012);
  }finally{globalThis.fetch=oldFetch;}
});
test('rettifica ufficiale a parità di chiave aggiorna lo storico; le repliche e campioni scaduti non riscrivono',()=>{
  const row={source:'cpsm',metric:'pressione',station:'QA correzione',observedAt:stamp(2),value:1010};
  assert.equal(saveMeteoObservations([row],now).inserted,1);
  assert.equal(saveMeteoObservations([{...row,value:1011}],now).inserted,1);
  assert.equal(getMeteoHistory({metric:row.metric,station:row.station,hours:3,now}).points[0].value,1011);
  assert.equal(saveMeteoObservations([{...row,value:1011}],now).inserted,0);
  assert.equal(saveMeteoObservations([{...row,observedAt:stamp(49*60)}],now).inserted,0);
});
test('JSON marea: recupera tutti i timestamp, mantiene fonte/sensore e priorità del sensore senza regressioni temporali',()=>{
  const row=(station,minutes,value)=>({stazione:station,data:stamp(minutes),valore:String(value/100)});
  const first='Punta Salute Canal Grande',second='Punta Salute Canale Giudecca';
  const rows=[row(first,1,90),row(first,5,90),row(first,10,89),row(second,5,87)];
  assert.equal(saveJsonTideHistory(rows,now),4);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM tide_sensor_observations WHERE source='cpsm-json'").get().n,4);
  assert.equal(db.prepare('SELECT value_cm FROM tide_observations WHERE observed_at=?').get(stamp(5)).value_cm,90);
  saveJsonTideHistory([row(first,5,91)],now);
  assert.equal(db.prepare('SELECT value_cm FROM tide_observations WHERE observed_at=?').get(stamp(5)).value_cm,91);
  assert.equal(db.prepare('SELECT observed_at FROM tide_observations ORDER BY observed_at DESC LIMIT 1').get().observed_at,stamp(1));
  const before=db.prepare('SELECT total_changes() n').get().n;saveJsonTideHistory([row(first,5,91)],now);
  assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
});
