import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../config/security.js';
import db from '../config/database.js';

function loginDestination(req){
 if(req.path==='/documenti'||req.path==='/documenti/'||(req.path==='/'&&req.query?.view==='documenti'))return '/login.html?returnTo=%2Fdocumenti';
 if(req.path!=='/cambi'&&req.path!=='/cambi/'&&!(req.path==='/'&&req.query?.view==='cambi'))return '/login.html';
 const id=req.query?.richiesta;
 const valid=typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
 return '/login.html?returnTo='+encodeURIComponent('/cambi'+(valid?'?richiesta='+id:''));
}
export function requireAuth(req, res, next) {
  const token = req.cookies?.auth_token;
  const pageNavigation = (req.path === '/' || req.path === '/cambi' || req.path === '/cambi/' || req.path === '/documenti' || req.path === '/documenti/' || req.path === '/ordinanze' || req.path === '/ordinanze/' || req.path.endsWith('.html'))
    && req.get('Accept')?.includes('text/html');

  const publicPaths = [
    '/login.html',
    '/legal.html',
    '/about-data.html',
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/verify-otp',
    '/healthz',
    '/sw.js',
    '/manifest.webmanifest'
  ];

  if (
    publicPaths.includes(req.path) ||
    req.path.startsWith('/css/') ||
    req.path.startsWith('/icons/') ||
    req.path === '/js/login.js' || ['/js/app-update.js','/js/app-update-core.js','/js/ui-feedback.js','/js/form-validation-ui.js'].includes(req.path) ||
    ['/js/guide-login.js','/js/guide-ui.js','/js/guide-catalog.js','/js/detail-dialog.js'].includes(req.path) ||
    req.path === '/js/theme-init.js' || req.path === '/js/password-controls.js' || req.path === '/js/legal-return.js'
  ) {
    return next();
  }

  if (!token) {
    if (pageNavigation) return res.redirect(loginDestination(req));
    return res.status(401).json({ error: 'Accesso negato. Autenticazione richiesta.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const account = db.prepare('SELECT id, role, professional_role, group_name, active, verified, approved_at, session_version FROM users WHERE id = ?').get(decoded.id);
    if (!account || account.active !== 1 || account.verified !== 1 || !account.approved_at || (decoded.session_version??0)!==account.session_version) throw new Error('Account non attivo');
    req.user = { ...decoded, role: account.role, professional_role: account.professional_role, group_name: account.group_name };
    res.set('Cache-Control', 'no-store, private');
    next();
  } catch (err) {
    res.clearCookie('auth_token');
    if (pageNavigation) return res.redirect(loginDestination(req));
    return res.status(401).json({ error: 'Sessione scaduta o non valida.' });
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Operazione riservata agli amministratori.' });
  next();
}
