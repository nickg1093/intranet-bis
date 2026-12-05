import test from 'node:test';
import assert from 'node:assert/strict';
import { tideCategory } from '../public/js/tide-category.js';
import { SHIFT_COLORS,contrast,shiftColor,validShiftColor } from '../public/js/shift-colors.js';
import { tplExternalTarget,TPL_URL } from '../public/js/external-links.js';
import { operationalLineState } from '../public/js/operational-summary.js';
import { evaluatePassage,transitAlerts,serviceInstant } from '../src/services/schedule-transit.service.js';

test('fasce ufficiali CPSM: sei categorie e confini alti/bassi distinti',()=>{
  for(const [value,css] of [[-91,'low-extreme'],[-90,'low'],[-51,'low'],[-50,'normal'],[79,'normal'],[80,'raised'],[109,'raised'],[110,'high'],[139,'high'],[140,'exceptional']])assert.equal(tideCategory(value).css,css);
  assert.equal(tideCategory(null).css,'unknown');
  assert.equal(tideCategory(-80).label,'Marea sotto i valori normali');
});
test('palette e colori esadecimali: testo e icone sempre almeno AA, anche su nero o bianco',()=>{
  for(const id of [...SHIFT_COLORS.map(c=>c.id),'#000000','#ffffff','#0000ff','#777777','#ff0000','#00ff00','#123456']){
    const color=shiftColor(id);assert.ok(contrast(color.hex,color.foreground)>=4.5,id);
  }
  for(let r=0;r<256;r+=17)for(let g=0;g<256;g+=17)for(let b=0;b<256;b+=17){
    const hex='#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
    const color=shiftColor(hex);assert.ok(contrast(color.hex,color.foreground)>=4.5,hex);
  }
  for(const bad of ['red','#fff','#12345678','url(x)',';color:red',null,{}])assert.equal(validShiftColor(bad),false);
  assert.equal(validShiftColor('#ABCDEF'),true);assert.equal(validShiftColor('violet'),true);
});
test('apertura esterna: Android standalone con intent e fallback HTTPS; iOS/desktop con link ordinario',()=>{
  const intent=tplExternalTarget('Mozilla Android Chrome/145',true);
  assert.match(intent,/^intent:\/\/veneziatpl\.onrender\.com/);
  assert.ok(intent.includes('S.browser_fallback_url='+encodeURIComponent(TPL_URL)));
  assert.equal(tplExternalTarget('iPhone Safari/605',true),TPL_URL);
  assert.equal(tplExternalTarget('Android Chrome/145',false),TPL_URL);
});
test('sintesi di linea: criticità distinta da incompletezza; nessuna promessa di servizio regolare',()=>{
  assert.equal(operationalLineState(null).color,'gray');
  const known={available:true,evidence_valid:true,assessed:3};
  assert.equal(operationalLineState(known).title,'Nessuna criticità rilevata');
  assert.equal(operationalLineState({...known,assessed:0}).title,'Nessun transito previsto');
  assert.equal(operationalLineState({...known,assessed:0}).color,'gray');
  assert.equal(operationalLineState({...known,assessed:0,unassigned:1}).title,'Valutazione incompleta');
  assert.equal(operationalLineState({...known,unassigned:1}).title,'Valutazione incompleta');
  assert.match(operationalLineState({...known,unassigned:1}).detail,/turno macchina non assegnato/);
  assert.equal(operationalLineState({...known,blocked:1}).title,'Verifiche necessarie');
  assert.equal(operationalLineState({...known,evidence_valid:false}).color,'gray');
});
test('valutazione di corsa: timestamp scaduti, campioni nulli e buchi nella previsione non diventano verde',()=>{
  const now=Date.parse('2026-11-23T09:00:00Z'),minute=60000;
  const window={from:now+10*minute,to:now+20*minute};
  const tide={available:true,livello_attuale:60,updated_at:new Date(now).toISOString(),forecast_available:true,
    forecast_updated_at:new Date(now).toISOString(),forecast_covered_until:new Date(now+3*3600000).toISOString(),
    punti:[{tipo:'previsione',time:new Date(now+25*minute).toISOString(),valore:60}]};
  assert.equal(evaluatePassage(window,tide,80,now),'allowed');
  for(const altered of [{...tide,updated_at:new Date(now-16*minute).toISOString()},
    {...tide,punti:tide.punti.map(p=>({...p,valore:null}))},
    {...tide,punti:[{tipo:'previsione',time:new Date(now+120*minute).toISOString(),valore:60}]}])
    assert.equal(evaluatePassage(window,altered,80,now),'unknown');
});
test('sintesi Blu/Arancio: assegnazioni conteggiate per la linea effettiva, non dal prefisso personale',()=>{
  const date='2026-11-23',now=serviceInstant(date,'09:50');
  const trip=(id,line,machine)=>({id,routeId:line,machineShift:machine,duties:[{code:'LAA2'}],
    stops:[{name:'Tronchetto',time:'10:00',stopId:'T'}],terminus:{name:'Ferrovia Compartimentale',time:'10:10',stopId:'F'},departureTime:'10:00'});
  const data=transitAlerts([{serviceDate:date,trips:[trip('blu','B','LBD0'),trip('arancio','A','LAA0')]}],new Map(),{available:false},now);
  assert.equal(data.byLine.B.unassigned,1);assert.equal(data.byLine.A.unassigned,1);
  assert.equal(data.byLine.B.available,true);assert.equal(data.byLine.B.evidence_valid,false);
});
