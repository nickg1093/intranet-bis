import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {performAppUpdate,activateAppWorker} from '../public/js/app-update-core.js';
import {aliUtilitySender} from '../src/services/mail-sender.js';
class Worker extends EventTarget {
  state='installed'; messages=[];
  postMessage(message){this.messages.push(message);queueMicrotask(()=>{this.state='activated';this.dispatchEvent(new Event('statechange'));});}
}
test('aggiornamento esplicito: stessa registrazione, attivazione attesa e un solo reload',async()=>{
  const worker=new Worker(),requests=[];let reloaded=0,registered=0,updated=0,savedRevision;
  const reg={waiting:worker,update:async()=>{updated++;}};
  await performAppUpdate({fetcher:async(url,options)=>{requests.push({url,options});return {ok:true,headers:{get:()=> 'release-2'}};},
    serviceWorkers:{register:async(url,options)=>{assert.equal(url,'/sw.js');assert.equal(options.scope,'/');assert.equal(options.updateViaCache,'none');registered++;return reg;}},
    documentUrl:'https://example.invalid/?view=turni#giorno',beforeReload:r=>{savedRevision=r;},reload:()=>{assert.equal(worker.state,'activated');reloaded++;}});
  assert.equal(registered,1);assert.equal(updated,1);assert.equal(reloaded,1);assert.equal(savedRevision,'release-2');
  assert.deepEqual(worker.messages,[{type:'ALI_UTILITY_ACTIVATE_UPDATE'}]);
  assert.equal(requests[0].options.cache,'no-store');assert.equal(requests[1].url,'https://example.invalid/?view=turni');assert.equal(requests[1].options.cache,'reload');
});
test('assenza rete, errore del worker e timeout non ricaricano né disinstallano l’app',async()=>{
  let reloaded=0,registrations=0;
  const common={documentUrl:'https://example.invalid/',reload:()=>{reloaded++;},serviceWorkers:{register:async()=>{registrations++;}}};
  await assert.rejects(performAppUpdate({...common,fetcher:async()=>({ok:false})}),/Server non disponibile/);
  assert.equal(registrations,0);
  await assert.rejects(performAppUpdate({...common,fetcher:async()=>({ok:true,headers:{get:()=>null}}),registration:{update:async()=>{throw Error('offline');}}}),/offline/);
  await assert.rejects(performAppUpdate({...common,timeoutMs:5,fetcher:()=>new Promise(()=>{})}),/troppo lento/);
  const failed=new Worker();failed.state='redundant';await assert.rejects(activateAppWorker({waiting:failed}),/non disponibile/);
  assert.equal(reloaded,0);
});
test('worker: attivazione approvata, eliminazione delle sole cache pubbliche proprie',async()=>{
  const listeners={},deleted=[];let activated=0,claimed=0;const pending=[];
  const self={addEventListener:(type,fn)=>{listeners[type]=fn;},skipWaiting:async()=>{activated++;},clients:{claim:async()=>{claimed++;}}};
  vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,URL,caches:{open:async()=>({addAll:async list=>{assert.ok(list.every(path=>!path.startsWith('/api/')));}}),keys:async()=>['intranet-nav-v46','intranet-nav-v47','altro-archivio'],delete:async key=>{deleted.push(key);}}});
  const event={waitUntil:promise=>pending.push(promise)};
  listeners.install(event);await Promise.all(pending);assert.equal(activated,0);
  listeners.activate(event);await Promise.all(pending);assert.deepEqual(deleted,['intranet-nav-v46','intranet-nav-v47']);assert.equal(claimed,1);
  listeners.message({...event,data:{type:'ALI_UTILITY_ACTIVATE_UPDATE'}});await Promise.all(pending);assert.equal(activated,1);
  assert.equal(listeners.push,undefined);
});
test('ALI Utility: nome completo/breve stabile e mittente senza modificare l’indirizzo',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../public/manifest.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.name,'ALI Utility');assert.equal(manifest.short_name,'ALI Utility');
  assert.equal(manifest.id,'/');assert.equal(manifest.start_url,'/');assert.equal(manifest.scope,'/');
  assert.deepEqual(aliUtilitySender('"Nome precedente" <person@example.invalid>'),{name:'ALI Utility',address:'person@example.invalid'});
  assert.deepEqual(aliUtilitySender('person@example.invalid'),{name:'ALI Utility',address:'person@example.invalid'});
  assert.throws(()=>aliUtilitySender('person@example.invalid\r\nBcc: altro@example.invalid'));
});
test('aggiornamento disponibile prima del login; codice e API personali restano protetti',async()=>{
  const {default:app}=await import('../src/app.js');const server=createServer(app);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  try {
    for(const path of ['/js/app-update.js','/js/app-update-core.js','/js/ui-feedback.js','/manifest.webmanifest'])assert.equal((await fetch(base+path)).status,200,path);
    assert.equal((await fetch(base+'/js/app.js')).status,401);assert.equal((await fetch(base+'/api/shifts')).status,401);
    const login=await (await fetch(base+'/login.html')).text();assert.match(login,/data-app-update/);assert.doesNotMatch(login,/Intranet Navigazione/);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
