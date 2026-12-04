// Solo prima di aprire HTTP: nessuna operazione utente è stata accettata.
// execve sostituisce il processo su Render/Linux e rilegge lo snapshot remoto.
export function canRetryStartup(error, attempt, platform=process.platform) {
  return error?.status===409 && Number.isInteger(attempt) && attempt>=0 && attempt<5 && platform==='linux';
}
export async function retryStartup(error, db) {
  const attempt=Number(process.env.INTRANET_STARTUP_RETRY || 0);
  if (!canRetryStartup(error,attempt) || typeof process.execve!=='function') throw error;
  db.close();
  console.warn(`Archivio aggiornato durante avvio: nuovo ripristino (${attempt+1}/5).`);
  await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));
  process.execve(process.execPath,[process.execPath,...process.execArgv,...process.argv.slice(1)],{...process.env,INTRANET_STARTUP_RETRY:String(attempt+1)});
}
