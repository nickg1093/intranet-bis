import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const record={source:'comune',id:'comune:1',number:'1',title:'Traffico acqueo',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica=1',published:'04/12/2026',ambito:'Traffico acqueo',luogo:'Murano'};
test('publisher retains previous archive on invalid batch, updates only valid official records',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ordinances-publisher-'));
 try{
  const file=join(dir,'ordinances.json'),batchFile=join(dir,'batch.json');
  const batch={source:'comune',checkedAt:'2026-12-04T10:00:00.000Z',partial:true,candidates:1,records:[record]};
  await writeFile(batchFile,JSON.stringify(batch));await exec(process.execPath,['scripts/publish-ordinances-archive.mjs',file,batchFile]);
  const saved=await readFile(file,'utf8');assert.equal(JSON.parse(saved).records[0].luogo,'Murano');
  await writeFile(batchFile,JSON.stringify({...batch,records:[{...record,url:'https://evil.example/'}]}));
  await assert.rejects(exec(process.execPath,['scripts/publish-ordinances-archive.mjs',file,batchFile]));
  assert.equal(await readFile(file,'utf8'),saved);
  await writeFile(batchFile,JSON.stringify({...batch,records:[],checkedAt:'2026-12-05T10:00:00.000Z'}));
  await assert.rejects(exec(process.execPath,['scripts/publish-ordinances-archive.mjs',file,batchFile]));
  assert.equal(await readFile(file,'utf8'),saved);
 }finally{await rm(dir,{recursive:true,force:true})}
});
