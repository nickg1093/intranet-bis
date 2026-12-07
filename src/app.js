import {seasonalHealth} from './services/seasonal-remote.js';
import {fleetHealth} from './services/fleet-remote.js';
import documentsRoutes from './routes/documents.routes.js';
import notificationRoutes from './routes/notifications.routes.js';
// Carica la configurazione locale prima dei moduli che leggono le variabili d'ambiente.
import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import rateLimit from 'express-rate-limit';
import { persistPendingWrites } from './config/database.js';
import { trackUsage } from './services/usage.js';

import { requireAuth } from './middleware/auth.js';
import {canEnterDocumentManagement} from './services/document-authorization.js';
import authRoutes from './routes/auth.routes.js';
import boatsRoutes from './routes/boats.routes.js';
import chatRoutes from './routes/chat.routes.js';
import gtfsRoutes from './routes/gtfs.routes.js';
import crewRoutes from './routes/crew.routes.js';
import tideRoutes from './routes/tide.routes.js';
import moseRoutes from './routes/mose.routes.js';
import visibilityRoutes from './routes/visibility.routes.js';
import favoritesRoutes from './routes/favorites.routes.js';
import adminRoutes from './routes/admin.routes.js';
import shiftsRoutes from './routes/shifts.routes.js';
import shiftSwapsRoutes from './routes/shift-swaps.routes.js';
import machineBoatsRoutes from './routes/machine-boats.routes.js';
import privacyRoutes from './routes/privacy.routes.js';
import preferencesRoutes from './routes/preferences.routes.js';
import { requirePrivacy } from './services/privacy.js';
import { legalNotice } from './services/legal-notice.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(trackUsage);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  // Le mattonelle OSM richiedono l'origine del sito; URL e dati personali
  // non vengono inviati a domini esterni.
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'DENY');
  res.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org; font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  // Limita getDisplayMedia di questa origine; non impedisce le catture dell'OS.
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), display-capture=()');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store, private');
  if (process.env.NODE_ENV === 'production' && req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
  next();
});
// Render termina HTTPS sul proprio proxy. L'IP client serve ai limiti per
// accesso; un hop evita di trattare tutti i dipendenti come un solo proxy.
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  // Più colleghi possono condividere lo stesso IP aziendale: il limite
  // delle API riservate si applica al singolo account verificato.
  keyGenerator: req => `user:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Troppe richieste inviate. Riprova più tardi.' }
});
// The lightweight, read-only consent probe has its own bounded account
// budget. Multiple signed-in devices cannot consume the operational quota
// merely by leaving Cambio open. Mutations never enter this bucket.
const swapAccessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 240,
  keyGenerator: req => `user:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Verifiche di accesso troppo frequenti. Riprova più tardi.' }
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Troppe richieste inviate. Riprova più tardi.' }
});

// Health check indipendente dall'archivio remoto: il ping non deve fallire
// solo perché GitHub sta rispondendo lentamente durante un riavvio/deploy.
app.get('/healthz', (req, res) => {
  const revision = process.env.RENDER_GIT_COMMIT;
  if (/^[a-f0-9]{40}$/i.test(revision || '')) res.set('X-Deploy-Commit', revision.slice(0, 12));
  const data=seasonalHealth();
  res.set('X-ALI-Data-Revision',data.revision).set('X-ALI-Feed-Id',data.feedId||'none').set('X-ALI-CSV-Id',data.csvId||'bootstrap').set('X-ALI-Feed-From',data.from||'none').set('X-ALI-Feed-Through',data.through||'none');
  const fleet=fleetHealth();
  res.set('X-ALI-Fleet-Revision',fleet.revision||'bootstrap').set('X-ALI-Fleet-Id',fleet.active||'bootstrap');
  res.set('Cache-Control', 'no-store').status(200).send('OK');
});
app.use(['/api/auth/login', '/api/auth/register', '/api/auth/verify-otp', '/api/auth/request-update-otp'], authLimiter);
app.use(express.json({ limit: '32kb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 40 }));
app.use(cookieParser());
// Le richieste che modificano dati devono provenire dalla stessa origine.
// SameSite protegge il cookie, ma non sostituisce questa verifica lato server.
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.path.startsWith('/api/')) return next();
  const site = req.get('Sec-Fetch-Site');
  const origin = req.get('Origin');
  const expected = `${req.protocol}://${req.get('host')}`;
  res.vary('Origin').vary('Sec-Fetch-Site');
  if (site && site !== 'same-origin') return res.status(403).json({ error: 'Origine della richiesta non consentita.' });
  if (origin && origin !== expected) return res.status(403).json({ error: 'Origine della richiesta non consentita.' });
  if (process.env.NODE_ENV === 'production' && !origin && site !== 'same-origin')
    return res.status(403).json({ error: 'Origine della richiesta non verificabile.' });
  next();
});
// Prima di inviare una risposta, rendi durevoli le scritture SQLite.
// Se GitHub non conferma il commit cifrato, la modifica resta in coda e il
// client riceve 503: non mostriamo una conferma che potrebbe andare persa.
app.use((req, res, next) => {
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const originalEnd = res.end.bind(res);
  let ending = false;
  res.end = (...args) => {
    if (ending) return res;
    ending = true;
    persistPendingWrites().then(() => originalEnd(...args)).catch((error) => {
      console.error('Persistenza GitHub non riuscita:', error.message);
      if (res.headersSent) return originalEnd(...args);
      res.statusCode = 503;
      res.removeHeader('Content-Length');
      res.removeHeader('Content-Encoding');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      originalEnd(JSON.stringify({ error: 'Archivio temporaneamente non disponibile. La modifica non è stata confermata.' }));
    });
    return res;
  };
  next();
});

app.use('/api/auth', authRoutes);

app.use(requireAuth);
app.get('/cambi', (req,res) => {const id=req.query.richiesta;const valid=typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);return res.set('Cache-Control','no-store, private').set('X-Robots-Tag','noindex, nofollow').redirect('/?view=cambi'+(valid?'&richiesta='+encodeURIComponent(id):''));});
app.get('/documenti', (req,res)=>{if(req.query.gestione==='1'&&!canEnterDocumentManagement(req.user.id))return res.status(403).send('Accesso riservato agli amministratori.');res.set('Cache-Control','no-store, private').set('X-Robots-Tag','noindex, nofollow').redirect('/?view=documenti'+(req.query.gestione==='1'?'&gestione=1':''));});
app.get('/ordinanze', (_req,res) => res.set('Cache-Control','no-store, private').set('X-Robots-Tag','noindex, nofollow').sendFile(path.join(__dirname,'views/ordinanze.html')));
app.use('/api', (req, res, next) => {
  if(!req.user)return next();
  if(req.method==='GET'&&/^\/shift-swaps\/consent\/?$/i.test(req.path))return swapAccessLimiter(req,res,next);
  return apiLimiter(req,res,next);
});

// Le anteprime hanno nomi versionati e sono identiche per tutti: il browser le
// conserva sul dispositivo, evitando nuovi trasferimenti a ogni accesso.
// Serve only pinned PDF rendering assets from the authenticated origin.
const pdfAssets=path.join(__dirname,'../node_modules/pdfjs-dist');
app.get('/vendor/pdfjs/:asset',(req,res,next)=>{
  if(!['pdf.mjs','pdf.worker.mjs'].includes(req.params.asset))return next();
  res.type('application/javascript').sendFile(path.join(pdfAssets,'legacy/build',req.params.asset));
});
for(const directory of ['cmaps','standard_fonts']){
  app.use('/vendor/pdfjs/'+directory,express.static(path.join(pdfAssets,directory),{index:false,redirect:false,fallthrough:false,cacheControl:false}));
}
app.use('/media', express.static(path.join(__dirname, '../public/media'), { maxAge: '30d', immutable: true }));
app.get('/legal.html',(_req,res)=>res.set('Cache-Control','no-store').type('html').send(legalNotice.html.replace('<a class="btn btn-secondary" href="/login.html">Torna all’accesso</a>','<a id="legal-return" class="btn btn-secondary" href="/login.html">Torna all’accesso</a><script src="/js/legal-return.js" defer></script>')));
app.use(express.static(path.join(__dirname, '../public')));

app.use('/api/documents', documentsRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/privacy', privacyRoutes);
app.use('/api/preferences', preferencesRoutes);
app.use('/api/boats', requirePrivacy('operational'), boatsRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/gtfs', requirePrivacy('operational'), gtfsRoutes);
app.use('/api/crew', crewRoutes);
app.use('/api/tide', requirePrivacy('operational'), tideRoutes);
app.use('/api/mose', requirePrivacy('operational'), moseRoutes);
app.get('/api/ordinances', requirePrivacy('operational'), async (req,res)=>{
  res.set('Cache-Control','private, no-store');
  let fallback=false;
  if(req.query.view==='search'){
    const {parseConsultationQuery,consultPartitioned}=await import('./services/ordinances-consultation-api.js');
    let options;
    try{options=parseConsultationQuery(req.query)}catch{return res.status(400).json({error:'Filtri ordinanze non validi.'})}
    try{
      const paged=await consultPartitioned(options);
      if(paged?.conflict)return res.status(409).json({error:'Archivio aggiornato; ripetere la ricerca.'});
      if(paged)return res.json(paged);
    }catch{
      // The legacy reserve is safe only while both formats are dual-published.
      // Never mix pages from different snapshots or modes.
      if(options.offset||process.env.ORDINANCES_PARTITIONS_LEGACY_FALLBACK==='0')return res.status(503).json({error:'Ricerca archivio temporaneamente non disponibile.'});
      fallback=true;
    }
  }
  try { const {ordinancesCollector}=await import('./services/ordinances.service.js'); const {combineOrdinances}=await import('./services/ordinances-snapshot.js'); const remoteModule=await import('./services/ordinances-remote.js'); const remote=remoteModule.configuredRemoteArchive(); const remoteFlight=!process.env.ORDINANCES_ARCHIVE_PATH&&remote?remote.refresh():null; const snapshot=await ordinancesCollector.refresh(); const result=await combineOrdinances(snapshot,undefined,remoteFlight?{refresh:()=>remoteFlight}:remote); res.json(fallback?{...result,mode:'legacy-fallback',archiveStatus:'Modalità di riserva: '+(result.archiveStatus||'archivio precedente')}:result); }
  catch { res.status(503).json({error:'Ordinanze temporaneamente non disponibili.'}); }
});
app.use('/api/visibility', requirePrivacy('operational'), visibilityRoutes);
app.use('/api/favorites', favoritesRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/shifts', requirePrivacy('calendar'), shiftsRoutes);
app.use('/api/shift-swaps', shiftSwapsRoutes);
app.use('/api/machine-boats', requirePrivacy('operational'), machineBoatsRoutes);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Funzione non disponibile.' }));
// Non inviare stack, query SQL o dettagli dei fornitori al browser.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.type === 'entity.too.large' ? 413 : error.type === 'entity.parse.failed' || error.status === 400 ? 400 : 500;
  if (status === 500) console.error('Errore applicativo non gestito.');
  res.status(status).json({ error: status === 413 ? 'Richiesta troppo grande.' : status === 400 ? 'Richiesta non valida.' : 'Operazione temporaneamente non disponibile.' });
});

export default app;


