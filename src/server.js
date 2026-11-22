import app from './app.js';
import db, { persistInitialDatabase } from './config/database.js';
import { syncBoatsFromCsv } from './services/boats-csv.js';
import { startTideCollector } from './services/tide.service.js';
import { startMeteoCollector } from './services/meteo-history.service.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = process.env.PORT || 3000;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// In produzione l'archivio remoto viene ripristinato e la migrazione salvata
// prima che il controllo di salute possa dichiarare il servizio pronto.
const importedBoats = await syncBoatsFromCsv(db, path.join(projectRoot, 'resources', 'boats.csv'));
console.log(`Imbarcazioni caricate dal CSV: ${importedBoats}`);
await persistInitialDatabase();

const server = app.listen(PORT, () => {
  console.log(`Server Intranet Aziendale attivo sulla porta ${PORT}`);
  console.log(`Ambiente: ${process.env.NODE_ENV || 'development'}`);
});
startTideCollector();
startMeteoCollector();

// Stesso controllo leggero del progetto Venezia TPL. Il ping locale è utile
// mentre il processo è vivo; il workflow GitHub resta il controllo esterno.
if (process.env.NODE_ENV === 'production') {
  const healthUrl = 'https://intranet-imbarcazioni-aziendali.onrender.com/healthz';
  setInterval(() => {
    fetch(healthUrl, { signal: AbortSignal.timeout(15_000) })
      .catch(error => console.warn('Autoping:', error.message));
  }, 10 * 60 * 1000).unref();
}

function closeGracefully(signal) {
  console.log(`Ricevuto ${signal}; chiusura ordinata.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => closeGracefully('SIGTERM'));
process.on('SIGINT', () => closeGracefully('SIGINT'));
