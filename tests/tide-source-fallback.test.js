import test from 'node:test';
import assert from 'node:assert/strict';
import db from '../src/config/database.js';

test('blocked JSON uses the official table; stale primary tries alias; stale sources never renew a measure', async () => {
  const originalFetch = globalThis.fetch, originalNow = Date.now;
  let now = Date.parse('2026-11-27T07:56:00Z'), mode = 'blocked', tableCalls = 0, aliasCalls = 0;
  Date.now = () => now;
  const { getTideData, stopTideCollector, tideInternals } = await import('../src/services/tide.service.js');
  const table = '<table><tr><td>2026-11-27 08:45:00</td><td>0.66</td></tr><tr><td>2026-11-27 08:50:00</td><td>0.68</td></tr></table>';
  globalThis.fetch = async url => {
    if (url.includes('Punta_Salute.html')) { tableCalls++; return new Response(table); }
    if (url.includes('previsione.json')) return Response.json([{DATA_PREVISIONE:'2026-11-27 08:00:00',DATA_ESTREMALE:'2026-11-27 13:00:00',VALORE:'90',TIPO_ESTREMALE:'max'}]);
    if (url.includes('livello.json')) {
      if (url.includes('www.dati.')) aliasCalls++;
      if (mode === 'blocked') return new Response('<html>blocked</html>');
      return Response.json([{stazione:'Punta Salute Canal Grande', data: mode === 'alias' && url.includes('www.dati.') ? new Date(now-60_000).toISOString() : '2026-11-27 08:50:00', valore:'0.70'}]);
    }
    throw new Error('Source unavailable');
  };
  try {
    const fromTable = await getTideData({force:true});
    assert.equal(fromTable.livello_attuale,68);
    assert.equal(fromTable.updated_at,'2026-11-27T07:50:00.000Z');
    assert.equal(fromTable.available,true);
    assert.match(fromTable.source,/tabella ufficiale/);
    assert.ok(!fromTable.error);
    assert.equal(tableCalls,1); // current observation and history share the request
    now += 20*60_000; mode='alias';
    const fromAlias = await getTideData({force:true});
    assert.equal(fromAlias.livello_attuale,70);
    assert.equal(fromAlias.updated_at,new Date(now-60_000).toISOString());
    assert.equal(aliasCalls,2);
    now += 20*60_000; mode='stale';
    const stale = await getTideData({force:true});
    assert.equal(stale.available,false);
    assert.equal(stale.updated_at,fromAlias.updated_at);
    assert.ok(stale.error);
    assert.throws(()=>tideInternals.currentTableReading(tideInternals.parseRecentHistory(table,now),now),/senza misure recenti/);
  } finally {
    await stopTideCollector(); globalThis.fetch=originalFetch; Date.now=originalNow; db.close();
  }
});
