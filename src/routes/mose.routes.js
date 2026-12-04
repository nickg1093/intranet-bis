import { Router } from 'express';
import { refreshMose } from '../services/mose.service.js';

const router = Router();

// Protezione e limite per account sono applicati da src/app.js. Il servizio
// condivide una sola risposta cache per tutti i client collegati.
router.get('/', async (req, res) => {
  const state = await refreshMose();
  res.set('Cache-Control', 'no-store, private').json(state);
});

export default router;
