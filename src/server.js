import {startSeasonalReader,stopSeasonalReader} from './services/seasonal-remote.js';
import {fleetRemoteEnabled,startFleetReader,stopFleetReader} from './services/fleet-remote.js';
import {startMoseCollector,stopMoseCollector} from './services/mose.service.js';
import app from './app.js';
import db, { persistInitialDatabase, persistPendingWrites, hasArchiveConflict, onArchiveConflict } from './config/database.js';
import { syncBoatsFromCsv } from './services/boats-csv.js';
import { startTideCollector, stopTideCollector } from './services/tide.service.js';
import { startMeteoCollector, stopMeteoCollector } from './services/meteo-history.service.js';
import { drainAndPersist } from './services/graceful-shutdown.js';
import { startContinuityMonitor,stopContinuityMonitor } from './services/continuity-monitor.js';
import { retryStartup } from './services/startup-retry.js';
import { syncAllRosters } from './services/shift-swaps.service.js';
import { pruneExpiredOtps } from './services/privacy-retention.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = process.env.PORT || 3000;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// In produzione l'archivio remoto viene ripristinato e la migrazione salvata
// prima che il controllo di salute possa dichiarare il servizio pronto.
// On a remote-enabled restart, never overwrite a restored fleet with a stale bundle.
if(!fleetRemoteEnabled()||!db.prepare('SELECT id FROM boats LIMIT 1').get()){
 const importedBoats=await syncBoatsFromCsv(db,path.join(projectRoot,'resources','boats.csv'));
 console.log('Imbarcazioni caricate dal CSV locale: '+importedBoats);
}
await startSeasonalReader();
await startFleetReader({database:db,persist:persistPendingWrites,canWrite:()=>!hasArchiveConflict()});
syncAllRosters();
pruneExpiredOtps(db);
try { await persistInitialDatabase(); } catch(error) { await retryStartup(error,db); }
delete process.env.INTRANET_STARTUP_RETRY;

const server = app.listen(PORT, () => {
  console.log(`Server ALI Utility attivo sulla porta ${PORT}`);
  console.log(`Ambiente: ${process.env.NODE_ENV || 'development'}`);
});
startTideCollector();
startMeteoCollector();
startMoseCollector();
startContinuityMonitor();
let rosterSyncFlight=null;
const rosterTimer=setInterval(()=>{
 if(rosterSyncFlight||hasArchiveConflict())return;
 rosterSyncFlight=Promise.resolve().then(()=>{pruneExpiredOtps(db);syncAllRosters();return persistPendingWrites();}).catch(error=>console.warn('Riallineamento Prospetto non confermato:',error.name)).finally(()=>{rosterSyncFlight=null;});
},15*60*1000);rosterTimer.unref();
async function stopRosterSync(){clearInterval(rosterTimer);await rosterSyncFlight;}

// Stesso controllo leggero del progetto Venezia TPL. Il ping locale è utile
// mentre il processo è vivo; il workflow GitHub resta il controllo esterno.
if (process.env.NODE_ENV === 'production') {
  const healthUrl = 'https://intranet-imbarcazioni-aziendali.onrender.com/healthz';
  setInterval(() => {
    fetch(healthUrl, { signal: AbortSignal.timeout(15_000) })
      .catch(error => console.warn('Autoping:', error.message));
  }, 10 * 60 * 1000).unref();
}

let closing=false;
const archiveConflictShutdown=new AbortController();
async function closeGracefully(signal) {
  if (closing) return; closing=true;
  console.log(`Ricevuto ${signal}; chiusura ordinata.`);
  const deadline=setTimeout(()=>{console.error('Tempo di chiusura esaurito: ultimo consolidamento non confermato.');process.exit(1);},25_000);
  deadline.unref();
  try {
    await drainAndPersist(server,[stopTideCollector,stopMeteoCollector,stopMoseCollector,stopRosterSync,stopSeasonalReader,stopFleetReader,stopContinuityMonitor],async () => {
      // A stale instance must never flush its database over the newer archive.
      // Requests not durably saved receive 503; Render restarts and restores
      // the authoritative snapshot before accepting traffic again.
      if (hasArchiveConflict()) return;
      try { await persistPendingWrites(); }
      catch (error) { if (!hasArchiveConflict()) throw error; }
    },{conflictSignal:archiveConflictShutdown.signal,onForcedClose:()=>console.warn('Conflitto archivio: connessioni residue interrotte, scritture non confermate non pubblicate.')});
    clearTimeout(deadline);
    if (hasArchiveConflict()) {
      console.error('Conflitto archivio: istanza obsoleta arrestata senza sovrascrivere dati; necessario nuovo ripristino.');
      process.exit(1);
    }
    db.pragma('wal_checkpoint(TRUNCATE)');db.close();
    console.log('Archivio consolidato; chiusura completata.');process.exit(0);
  } catch { console.error('Consolidamento in chiusura non confermato.');process.exit(1); }
}

process.on('SIGTERM', () => closeGracefully('SIGTERM'));
process.on('SIGINT', () => closeGracefully('SIGINT'));
onArchiveConflict(() => {archiveConflictShutdown.abort();void closeGracefully('conflitto archivio remoto');});
