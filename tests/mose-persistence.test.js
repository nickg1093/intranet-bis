import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import db from '../src/config/database.js';
import {refreshMose,resetMoseForTest} from '../src/services/mose.service.js';
test('MOSE conserva lo stato ufficiale e il suo orario dopo riavvio, con freschezza rivalutata',async()=>{
  resetMoseForTest();
  const now=Date.now(),html='<table><thead><tr><th>Bocche di porto</th><th>Barriere</th><th>Stato</th></tr></thead><tbody>'+['Treporti','San Nicolò','Malamocco','Chioggia']
    .map(name=>'<tr><td>Bocca '+name+'</td><td>'+name+'</td><td>Paratoie in recesso</td></tr>').join('')+'</tbody></table>';
  const result=await refreshMose({now,fetchFn:async()=>new Response(html)});assert.equal(result.available,true);
  const saved=JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='mose_snapshot_v1'").get().value);
  assert.equal(saved.checked_at,new Date(now).toISOString());
  const child=spawnSync(process.execPath,['--input-type=module','-e',`import {snapshotMose} from './src/services/mose.service.js';console.log(JSON.stringify(snapshotMose(${now+46*60000})));`],
    {cwd:process.cwd(),env:{...process.env,GITHUB_TOKEN:'',GITHUB_DATA_REPO:'',DATA_ENCRYPTION_KEY:''},encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);const restored=JSON.parse(child.stdout.trim());
  assert.equal(restored.restored,true);assert.equal(restored.stale,true);assert.equal(restored.letto,saved.checked_at);assert.equal(restored.barriere.length,4);
});
