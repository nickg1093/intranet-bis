import app from './app.js';
import db, { persistInitialDatabase } from './config/database.js';
import { syncBoatsFromCsv } from './services/boats-csv.js';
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

function closeGracefully(signal) {
  console.log(`Ricevuto ${signal}; chiusura ordinata.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => closeGracefully('SIGTERM'));
process.on('SIGINT', () => closeGracefully('SIGINT'));
