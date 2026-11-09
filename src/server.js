import app from './app.js';
import { persistInitialDatabase } from './config/database.js';

const PORT = process.env.PORT || 3000;

// In produzione l'archivio remoto viene ripristinato e la migrazione salvata
// prima che il controllo di salute possa dichiarare il servizio pronto.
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
