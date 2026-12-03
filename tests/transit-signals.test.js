import test from 'node:test';
import assert from 'node:assert/strict';
import { transitSignals,thresholdValue,boatPassages } from '../public/js/transit-signals.js';
import { weatherReadingStale, withWeatherAge } from '../public/js/weather-state.js';
const now=Date.parse('2026-11-23T12:00:00Z');
function tide(value,samples=Array(8).fill(value)) {
 return {available:true,livello_attuale:value,updated_at:new Date(now-5*60_000).toISOString(),forecast_available:true,
  forecast_updated_at:new Date(now-3600_000).toISOString(),forecast_covered_until:new Date(now+3*3600_000).toISOString(),
  punti:samples.map((valore,i)=>({time:new Date(now+(i+1)*15*60_000).toISOString(),valore,tipo:'previsione'}))};
}
test('semafori: misura valida entro soglia e intera previsione sotto soglia',()=>{
 const result=transitSignals(tide(60),80,now);
 assert.equal(result.now.color,'green');assert.equal(result.future.color,'green');
 assert.match(result.now.label,/entro soglia/);
});
test('semafori: soglia superata ora e nelle prossime due ore',()=>{
 const result=transitSignals(tide(90),80,now);
 assert.equal(result.now.color,'red');assert.equal(result.future.color,'red');
});
test('semafori: superamento futuro e rientro indicano l’istante del cambio',()=>{
 const rising=transitSignals(tide(60,[65,70,75,85,90,95,95,95]),80,now);
 assert.equal(rising.future.color,'amber');assert.equal(rising.future.time,now+52.5*60_000);
 const falling=transitSignals(tide(90,[85,75,70,65,60,60,60,60]),80,now);
 assert.equal(falling.now.color,'red');assert.equal(falling.future.color,'amber');assert.match(falling.future.short,/Rientra/);
});
test('semafori: tutti gli attraversamenti sono ordinati e le finestre istantanee sono escluse',()=>{
 const signal=transitSignals(tide(70,[90,70,90,90,80,90,90,90]),80,now);
 assert.deepEqual(signal.future.changes.map(change=>change.time),[7.5,22.5,37.5].map(minutes=>now+minutes*60_000));
 assert.match(signal.future.changes[1].label,/Rientro in soglia/);
});
test('semafori: un rientro rilevato dopo un buco resta una previsione parziale',()=>{
 const data=tide(70,[70,70,70,90,70,70,70,70]);
 data.punti=data.punti.slice(3);
 const signal=transitSignals(data,80,now);
 assert.equal(signal.future.partial,true);
 assert.match(signal.future.changes[0].label,/Rientro in soglia/);
});
test('semafori: dati obsoleti, soglia assente e previsione insufficiente non producono verde',()=>{
 const stale=transitSignals({...tide(60),updated_at:new Date(now-16*60_000).toISOString()},80,now);
 assert.equal(stale.now.color,'gray');assert.equal(stale.future.color,'gray');
 for(const missing of [null,undefined,'','   ',false,NaN]) assert.equal(transitSignals(tide(60),missing,now).now.color,'gray');
 for(const data of [{...tide(60),forecast_available:false},{...tide(60),forecast_updated_at:new Date(now-73*3600_000).toISOString()},tide(60,[60]),{...tide(60),punti:tide(60).punti.filter((_,i)=>i>2)}])
  assert.equal(transitSignals(data,80,now).future.color,'gray');
 assert.equal(thresholdValue(0),0);
});

test('semafori: campioni vuoti non diventano previsioni artificiali di zero cm',()=>{
 const data=tide(60);
 data.punti=data.punti.map(point=>({...point,valore:null}));
 assert.equal(transitSignals(data,80,now).future.color,'gray');
});
test('semafori: interpola il limite delle due ore senza includere un superamento successivo',()=>{
 const data=tide(60);data.punti=data.punti.filter(p=>Date.parse(p.time)<now+120*60_000);
 data.punti.push({time:new Date(now+125*60_000).toISOString(),valore:81,tipo:'previsione'});
 const result=transitSignals(data,80,now);
 assert.equal(result.future.color,'green');
});
test('passaggi aggiuntivi già configurati partecipano al confronto',()=>{
 assert.deepEqual(boatPassages({soglia_ponte_nuovo:85}).at(-1),['ponte_nuovo','Ponte nuovo']);
});
test('lo stato meteo rispetta il timestamp e distingue sensori lagunari e METAR',()=>{
 const reading={nome:'San Servolo',ultimoDato:new Date(now-26*60_000).toISOString(),stale:false};
 assert.equal(weatherReadingStale(reading,now),true);
 assert.equal(weatherReadingStale({...reading,nome:'LIPZ · Marco Polo'},now),false);
 assert.equal(weatherReadingStale({...reading,ultimoDato:null},now),true);
});

test('i riepiloghi meteo invecchiano anche con lo stesso payload HTTP senza alterare la cache',()=>{
 const payload=[{nome:'San Servolo',ultimoDato:new Date(now-24*60_000).toISOString(),stale:false}];
 assert.equal(withWeatherAge(payload,now)[0].stale,false);
 assert.equal(withWeatherAge(payload,now+2*60_000)[0].stale,true);
 assert.equal(payload[0].stale,false);
});
