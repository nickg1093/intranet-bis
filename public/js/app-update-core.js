const timeoutError = () => Error('Aggiornamento troppo lento. Riprova con una connessione stabile.');
async function bounded(promise, ms) {
  let timer;
  try { return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(timeoutError()),ms);})]); }
  finally {clearTimeout(timer);}
}
export async function readServerRevision(fetcher, timeoutMs=20000) {
  const response=await bounded(fetcher('/healthz',{cache:'no-store',credentials:'same-origin'}),timeoutMs);
  if(!response.ok)throw Error('Server non disponibile. L’app non è stata ricaricata.');
  return response.headers.get('X-Deploy-Commit')||null;
}
export async function registerAppWorker(serviceWorkers, timeoutMs=25000) {
  if(!serviceWorkers)return null;
  return bounded(serviceWorkers.register('/sw.js',{scope:'/',updateViaCache:'none'}),timeoutMs);
}
export function activateAppWorker(registration, timeoutMs=25000) {
  const worker=registration?.installing||registration?.waiting;
  if(!worker)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    let timer,done=false,requested=false;
    const finish=error=>{if(done)return;done=true;clearTimeout(timer);worker.removeEventListener('statechange',check);error?reject(error):resolve();};
    function check() {
      if(worker.state==='activated')return finish();
      if(worker.state==='redundant')return finish(Error('Nuova versione non disponibile. Riprova.'));
      if(worker.state==='installed'&&!requested){requested=true;try{worker.postMessage({type:'ALI_UTILITY_ACTIVATE_UPDATE'});}catch(error){finish(error);}}
    }
    worker.addEventListener('statechange',check);
    timer=setTimeout(()=>finish(timeoutError()),timeoutMs);check();
  });
}
/** Aggiorna la registrazione esistente. Non tocca cookie, storage o account. */
export async function performAppUpdate({fetcher,serviceWorkers,registration,documentUrl,reload,beforeReload=()=>{},timeoutMs=25000}) {
  const revision=await readServerRevision(fetcher,timeoutMs);
  const current=registration||await registerAppWorker(serviceWorkers,timeoutMs);
  if(current){await bounded(current.update(),timeoutMs);await activateAppWorker(current,timeoutMs);}
  const url=new URL(documentUrl);url.hash='';
  const page=await bounded(fetcher(url.href,{cache:'reload',credentials:'same-origin',headers:{Accept:'text/html'}}),timeoutMs);
  if(!page.ok)throw Error('La nuova pagina non è disponibile. Riprova più tardi.');
  beforeReload(revision);reload();return revision;
}
