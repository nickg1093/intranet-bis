import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('a running server drains and exits on archive conflict without overwriting the newer snapshot', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ali-runtime-conflict-'));
  const script = `
    let saved=false,writes=0;
    globalThis.fetch=async (url,options={})=>{
      const target=new URL(url), method=options.method||'GET';
      if(target.hostname==='api.github.com') {
        if(target.pathname.includes('/git/ref/'))return Response.json({object:{sha:'head'}});
        if(target.pathname.includes('/contents/state/database.enc')) {
          if(method==='PUT'){saved=true;writes++;console.log('ARCHIVE_WRITE',writes);return Response.json({content:{sha:'our-saved-blob'}});}
          if(!saved)return new Response('{}',{status:404});
          return Response.json({sha:'newer-blob-from-old-instance'});
        }
        throw Error('Unexpected GitHub API');
      }
      if(target.pathname.endsWith('/livello.json'))return Response.json([{stazione:'Punta Salute Canal Grande',data:new Date().toISOString(),valore:'0.69'}]);
      if(target.pathname.endsWith('/previsione.json'))return Response.json([{DATA_PREVISIONE:new Date().toISOString(),DATA_ESTREMALE:new Date(Date.now()+3600000).toISOString(),VALORE:'90',TIPO_ESTREMALE:'max'}]);
      throw Error('Source unavailable in isolated test');
    };
    await import('./src/server.js');
    const {persistPendingWrites,hasArchiveConflict,onArchiveConflict}=await import('./src/config/database.js');
    onArchiveConflict(async()=>{
      if(!hasArchiveConflict())throw Error('Missing conflict latch');
      try{await persistPendingWrites();throw Error('Stale instance wrote again');}
      catch(error){if(error.status!==409)throw error;}
      console.log('CONFLICT_LATCH_VERIFIED');
    });
    setTimeout(()=>{console.error('Recovery did not stop the server');process.exit(9);},5000).unref();
  `;
  try {
    const child = spawnSync(process.execPath, ['--input-type=module', '-'], {
      input:script, encoding:'utf8', timeout:12000,
      env:{...process.env, NODE_ENV:'test', PORT:'0', DB_PATH:path.join(dir,'test.sqlite'),
        GITHUB_TOKEN:'test-only', GITHUB_DATA_REPO:'test/repo', DATA_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64'),
        DOTENV_CONFIG_PATH:path.join(dir,'absent.env')}
    });
    assert.equal(child.error,undefined);
    assert.equal(child.status,1,child.stdout+child.stderr);
    assert.equal((child.stdout.match(/ARCHIVE_WRITE/g)||[]).length,1);
    assert.match(child.stdout,/CONFLICT_LATCH_VERIFIED/);
    assert.match(child.stderr,/istanza obsoleta arrestata senza sovrascrivere/);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
