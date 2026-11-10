import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../config/security.js';
import db from '../config/database.js';

export function requireAuth(req, res, next) {
  const token = req.cookies?.auth_token;

  const publicPaths = [
    '/login.html',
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
    req.path.startsWith('/js/login.js')
  ) {
    return next();
  }

  if (!token) {
    if (!req.path.startsWith('/api/') && req.accepts('html')) return res.redirect('/login.html');
    return res.status(401).json({ error: 'Accesso negato. Autenticazione richiesta.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const account = db.prepare('SELECT id, role, group_name, active, verified FROM users WHERE id = ?').get(decoded.id);
    if (!account || account.active !== 1 || account.verified !== 1) throw new Error('Account non attivo');
    req.user = { ...decoded, role: account.role, group_name: account.group_name };
    res.set('Cache-Control', 'no-store, private');
    next();
  } catch (err) {
    res.clearCookie('auth_token');
    if (!req.path.startsWith('/api/') && req.accepts('html')) return res.redirect('/login.html');
    return res.status(401).json({ error: 'Sessione scaduta o non valida.' });
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Operazione riservata agli amministratori.' });
  next();
}
