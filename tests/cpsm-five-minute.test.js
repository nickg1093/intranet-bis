import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCpsmFiveMinutePage,getCpsmFiveMinuteRows,
  resetCpsmFiveMinuteForTest} from '../src/services/cpsm-five-minute.service.js';

const now=Date.parse('2026-11-21T15:10:00Z');
const table=(columns,records)=>'<html><table><tr>'+columns.map(c=>'<th>'+c+'</th>').join('')+'</tr>'+
  records.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</table></html>';

test('Palazzo Cavalli: letture ogni cinque minuti anche quando valore invariato',()=>{
  const raw=table(['data','pressione','aria','umidità','sole','pioggia'],[
    ['2026-11-21 16:00:00','1015.5','9.2','54','0','0.0'],
    ['2026-11-21 16:05:00','1015.5','9.2','54','0','0.0'],
    ['2026-11-21 16:10:00','1015.6','9.3','55','0','0.0']
  ]);
  const rows=parseCpsmFiveMinutePage(raw,'Palazzo_Cavalli.html',now);
  const pressure=rows.filter(r=>r.metric==='pressione');
  assert.equal(pressure.length,3);
  assert.deepEqual(pressure.map(r=>r.value),[1015.5,1015.5,1015.6]);
  assert.deepEqual(pressure.map(r=>r.observedAt),
    ['2026-11-21T15:00:00.000Z','2026-11-21T15:05:00.000Z','2026-11-21T15:10:00.000Z']);
  assert.equal(rows.filter(r=>r.metric==='temparia').length,3);
  assert.equal(rows.filter(r=>r.metric==='umidita').length,3);
});
test('Misericordia: 5 minuti reali con vento, raffica e direzione',()=>{
  const html=table(['data','marea','direzione','vento','raffica','onda','onda max'],[
    ['2026-11-21 16:00:00','0.20','270','5.5','7.0','0.02','0.05'],
    ['2026-11-21 16:05:00','0.20','270','5.5','7.0','0.02','0.05'],
    ['2026-11-21 16:10:00','0.20','271','5.7','7.2','0.02','0.05']
  ]);
  const rows=parseCpsmFiveMinutePage(html,'Misericordia.html',now);
  assert.equal(rows.length,3);
  assert.deepEqual(rows.map(x=>x.value),[19.8,19.8,20.5]);
  assert.deepEqual(rows.map(x=>x.gust),[25.2,25.2,25.9]);
  assert.deepEqual(rows.map(x=>x.direction),[270,270,271]);
});
test('Punta Salute: temperatura acqua e righe testuali senza tr',()=>{
  const text='Data Livello Temp acqua\n2026-11-21 16:00:00 0.57 12.6\n2026-11-21 16:05:00 0.57 12.6\n';
  const rows=parseCpsmFiveMinutePage(text,'Punta_Salute.html',now);
  assert.deepEqual(rows.map(x=>x.value),[12.6,12.6]);
  assert.equal(rows[0].station,'Punta Salute');
});
test('valori mancanti, date non plausibili o vecchie: non inventare rilevazioni',()=>{
  const raw=table(['data','pressione','aria','umidità','sole','pioggia'],[
    ['2026-11-21 16:00:00','-999','9.1','54','0','0.0'],
    ['2026-11-21 16:05:00','','9.1','55','0','0.0'],
    ['2026-11-01 16:10:00','1015','9.1','55','0','0.0'],
    ['2026-11-21 16:10:00','9999','9.1','55','0','0.0']
  ]);
  const rows=parseCpsmFiveMinutePage(raw,'Palazzo_Cavalli.html',now);
  assert.equal(rows.some(x=>x.metric==='pressione'),false);
  assert.equal(rows.filter(x=>x.metric==='temparia').length,3);
});
test('scarica una volta ogni cinque minuti, esclude file vecchi e non blocca le fonti indipendenti',async()=>{
  resetCpsmFiveMinuteForTest();
  let calls=0;
  const fetchFn=async url=>{
    calls++;
    if(url.endsWith('Misericordia.html'))throw Error('offline');
    if(url.endsWith('Palazzo_Cavalli.html'))return new Response(table(['data','P','T','U','R','Rain'],[
      ['2026-11-21 16:00:00','1015','9','54','0','0']
    ]),{status:200});
    return new Response('Data Livello Temp\n2026-11-21 16:00:00 0.5 12.6',{status:200});
  };
  const [one,two]=await Promise.all([
    getCpsmFiveMinuteRows({fetchFn,now}),
    getCpsmFiveMinuteRows({fetchFn,now})
  ]);
  assert.equal(calls,3);
  assert.equal(one.length,4);
  assert.deepEqual(one,two);
  await getCpsmFiveMinuteRows({fetchFn,now:now+60_000});
  assert.equal(calls,3);
  resetCpsmFiveMinuteForTest();
});
