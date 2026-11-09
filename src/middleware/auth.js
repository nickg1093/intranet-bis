import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../config/security.js';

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
    if (req.accepts('html')) return res.redirect('/login.html');
    return res.status(401).json({ error: 'Accesso negato. Autenticazione richiesta.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    req.user = decoded;
    next();
  } catch (err) {
    res.clearCookie('auth_token');
    if (req.accepts('html')) return res.redirect('/login.html');
    return res.status(401).json({ error: 'Sessione scaduta o non valida.' });
  }
}
