import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createGitHubStore,decodeArchive} from '../src/services/github-store.js';
test('revoca: snapshot corrente conservato, solo storia dati distaccata, esito non completo',async()=>{
  process.env.GITHUB_TOKEN='test-only';process.env.GITHUB_DATA_REPO='test/repo';process.env.DATA_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');
  const dir=await mkdtemp(path.join(os.tmpdir(),'erasure-store-'));const file=path.join(dir,'db.sqlite');const db=new Database(file);
  db.exec("CREATE TABLE privacy_erasure_jobs(id INTEGER PRIMARY KEY,state TEXT,updated_at TEXT);INSERT INTO privacy_erasure_jobs VALUES(1,'pending',NULL);CREATE TABLE preserved(value TEXT);INSERT INTO preserved VALUES('other-user-data');");
  let head='old',blob=null,blobSha='blob';const calls=[];const original=global.fetch;
  global.fetch=async(url,options={})=>{
    const endpoint=new URL(url).pathname;const method=options.method||'GET';const body=options.body?JSON.parse(options.body):null;calls.push({endpoint,method,body});
    let result;
    if(endpoint.endsWith('/git/ref/heads/intranet-encrypted-data'))result={object:{sha:head}};
    else if(endpoint.includes('/contents/state/database.enc')&&method==='GET')result={sha:blobSha};
    else if(endpoint.includes('/contents/state/database.enc')&&method==='PUT'){blob=Buffer.from(body.content,'base64');blobSha='newblob';result={content:{sha:blobSha}};}
    else if(endpoint.endsWith('/git/commits/old'))result={tree:{sha:'current-tree'}};
    else if(endpoint.endsWith('/git/commits')&&method==='POST'){assert.deepEqual(body.parents,[]);assert.equal(body.tree,'current-tree');result={sha:'newroot'};}
    else if(endpoint.endsWith('/git/refs/heads/intranet-encrypted-data')&&method==='PATCH'){head=body.sha;result={object:{sha:head}};}
    else throw Error('Unexpected test API '+endpoint);
    return new Response(JSON.stringify(result),{status:200,headers:{'Content-Type':'application/json'}});
  };
  try{
    const store=createGitHubStore(),persisted={current:0};await store.persistDatabase(db,()=>1,persisted,v=>persisted.current=v,file);
    assert.equal(head,'newroot');assert.equal(persisted.current,1);
    const restored=new Database(decodeArchive(blob));
    assert.equal(restored.prepare('SELECT value FROM preserved').get().value,'other-user-data');
    assert.equal(restored.prepare('SELECT state FROM privacy_erasure_jobs').get().state,'provider_cleanup_required');restored.close();
    assert.equal(calls.filter(c=>c.method==='PATCH').length,1);
    assert.ok(calls.filter(c=>c.method==='PATCH').every(c=>c.endpoint.endsWith('/intranet-encrypted-data')));
  }finally{global.fetch=original;db.close();await rm(dir,{recursive:true,force:true});}
});

test('una seconda istanza non può sovrascrivere uno snapshot remoto più recente',async()=>{
  process.env.GITHUB_TOKEN='test-only';process.env.GITHUB_DATA_REPO='test/repo';process.env.DATA_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');
  const dir=await mkdtemp(path.join(os.tmpdir(),'archive-conflict-')),file=path.join(dir,'db.sqlite');
  const db=new Database(file);db.exec('CREATE TABLE privacy_erasure_jobs(id INTEGER PRIMARY KEY,state TEXT,updated_at TEXT)');
  let remote='initial',writes=0,version=1;const original=global.fetch;
  global.fetch=async(url,options={})=>{
    const endpoint=new URL(url).pathname;let result;
    if(endpoint.endsWith('/git/ref/heads/intranet-encrypted-data'))result={object:{sha:'head'}};
    else if(endpoint.endsWith('/contents/state/database.enc')&&options.method==='PUT'){writes++;remote='saved';result={content:{sha:remote}};}
    else if(endpoint.endsWith('/contents/state/database.enc'))result={sha:remote};
    else throw Error('Unexpected test API');
    return new Response(JSON.stringify(result),{status:200});
  };
  try {
    const store=createGitHubStore(),persisted={current:0};
    await store.persistDatabase(db,()=>version,persisted,value=>persisted.current=value,file);
    remote='newer-from-other-instance';version++;
    await assert.rejects(store.persistDatabase(db,()=>version,persisted,value=>persisted.current=value,file),/altra istanza|altr[a’]+.*istanza/);
    assert.equal(writes,1);assert.equal(persisted.current,1);assert.equal(remote,'newer-from-other-instance');
  } finally {global.fetch=original;db.close();await rm(dir,{recursive:true,force:true});}
});
