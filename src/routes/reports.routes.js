import { Router } from 'express';
import { randomInt } from 'node:crypto';
import db from '../config/database.js';
import { readFileSync } from 'node:fs';

const router = Router();

// Catalogo a tre livelli. Le vecchie segnalazioni conservano il testo salvato nel DB.
const ANOMALIE_STANDARD = Object.create(null);
const rows = readFileSync(new URL('../../resources/report-categories.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
if (rows.shift()?.trim() !== 'ambito;componente;anomalia') throw new Error('Intestazione categorie segnalazioni non valida');
for (const row of rows) {
  if (!row.trim() || row.startsWith('#')) continue;
  const parts = row.split(';');
  if (parts.length !== 3) throw new Error('Categoria segnalazione non valida');
  const [area, component, anomaly] = parts.map(value => value.trim());
  if (!area || !component || !anomaly || area.length > 80 || component.length > 80 || anomaly.length > 120 ||
      [area, component, anomaly].some(value => /[<>\r\n]/.test(value))) throw new Error('Categoria segnalazione non valida');
  const components = (ANOMALIE_STANDARD[area] ||= Object.create(null));
  const anomalies = (components[component] ||= []);
  if (anomalies.includes(anomaly)) throw new Error('Categoria segnalazione duplicata');
  anomalies.push(anomaly);
}

router.get('/standard-options', (req, res) => {
  res.json(ANOMALIE_STANDARD);
});

const updatesForReport = db.prepare(`
  SELECT ru.*, u.nome || ' ' || u.cognome AS autore_nome, u.matricola AS autore_matricola
  FROM report_updates ru JOIN users u ON ru.user_id = u.id
  WHERE ru.report_id = ? ORDER BY ru.created_at ASC, ru.id ASC
`);
const withUpdates = reports => reports.map(report => ({ ...report, updates: updatesForReport.all(report.id) }));

router.get('/summary', (req, res) => {
  const total = db.prepare('SELECT COUNT(*) AS n FROM reports').get().n;
  const latest = db.prepare(`SELECT r.code, r.created_at, b.nome AS boat_name
    FROM reports r JOIN boats b ON b.id = r.boat_id
    ORDER BY r.created_at DESC, r.id DESC LIMIT 1`).get() || null;
  res.json({ total, latest });
});

// Elenco generale paginato: evita di caricare tutta la cronologia in memoria.
router.get('/all', (req, res) => {
  const status = String(req.query.status || '');
  const query = String(req.query.q || '').trim();
  const boatId = req.query.boat_id ? Number(req.query.boat_id) : null;
  const offset = Number(req.query.offset || 0);
  if (!['', 'APERT', 'RISOL'].includes(status) || query.length > 80 ||
      (boatId !== null && (!Number.isSafeInteger(boatId) || boatId < 1)) ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
    return res.status(400).json({ error: 'Filtri segnalazioni non validi.' });
  }
  const where = [];
  const params = [];
  if (status) { where.push('r.stato = ?'); params.push(status); }
  if (boatId !== null) { where.push('r.boat_id = ?'); params.push(boatId); }
  if (query) {
    where.push('(r.code LIKE ? OR b.nome LIKE ? OR r.ambitos LIKE ? OR r.descrizione_std LIKE ?)');
    params.push(...Array(4).fill(`%${query}%`));
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM reports r JOIN boats b ON b.id = r.boat_id JOIN users u ON u.id = r.user_id ${clause}`;
  const total = db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...params).n;
  const items = db.prepare(`SELECT r.*, b.nome AS boat_name,
      u.nome || ' ' || u.cognome AS autore_nome, u.matricola AS autore_matricola
      ${from} ORDER BY r.created_at DESC, r.id DESC LIMIT 25 OFFSET ?`).all(...params, offset);
  res.json({ total, items: withUpdates(items), nextOffset: offset + items.length < total ? offset + items.length : null });
});

router.get('/boat/:boatId', (req, res) => {
  const reports = db.prepare(`
    SELECT r.*, u.nome || ' ' || u.cognome AS autore_nome, u.matricola AS autore_matricola
    FROM reports r
    JOIN users u ON r.user_id = u.id
    WHERE r.boat_id = ?
    ORDER BY r.created_at DESC
  `).all(req.params.boatId);

  res.json(withUpdates(reports));
});

router.post('/create', (req, res) => {
  if (req.user.professional_role === 'sailor' && req.user.role !== 'admin') return res.status(403).json({ error: 'Segnalazioni disponibili in sola lettura.' });
  const { boat_id, ambito, componente, anomalia, dettaglio } = req.body;

  if (!boat_id || !ambito || !componente || !anomalia) {
    return res.status(400).json({ error: 'Selezionare imbarcazione, ambito, componente e anomalia.' });
  }

  const boatId = Number(boat_id);
  if (!Number.isSafeInteger(boatId) || boatId < 1) {
    return res.status(400).json({ error: 'Imbarcazione non valida.' });
  }
  if (!db.prepare('SELECT 1 FROM boats WHERE id = ?').get(boatId)) return res.status(404).json({ error: 'Imbarcazione non trovata.' });
  if (!ANOMALIE_STANDARD[ambito]?.[componente]?.includes(anomalia)) {
    return res.status(400).json({ error: 'Selezionare ambito, componente e anomalia dall’elenco.' });
  }
  if (dettaglio != null && (typeof dettaglio !== 'string' || dettaglio.length > 1000)) {
    return res.status(400).json({ error: 'Le note possono contenere al massimo 1000 caratteri.' });
  }

  const code = 'SEG-' + new Date().getFullYear() + '-' + randomInt(100000, 1000000);

  const stmt = db.prepare(`
    INSERT INTO reports (code, boat_id, user_id, ambitos, descrizione_std, dettaglio, stato)
    VALUES (?, ?, ?, ?, ?, ?, 'APERT')
  `);

  const info = stmt.run(code, boatId, req.user.id, ambito, `${componente} — ${anomalia}`, dettaglio || '');
  res.json({ success: true, code, report_id: info.lastInsertRowid });
});

router.post('/update', (req, res) => {
  if (req.user.professional_role === 'sailor' && req.user.role !== 'admin') return res.status(403).json({ error: 'Segnalazioni disponibili in sola lettura.' });
  const { report_id, azione, commento } = req.body;

  if (!report_id || !azione) {
    return res.status(400).json({ error: 'Parametri mancanti.' });
  }
  const allowedActions = new Set(['CONFERMA_PRESENTE', 'MARCA_RISOLTO', 'COMMENTO']);
  if (!allowedActions.has(azione)) return res.status(400).json({ error: 'Azione non valida.' });
  if (azione === 'MARCA_RISOLTO' && req.user.role !== 'admin') return res.status(403).json({ error: 'Solo un amministratore può chiudere una segnalazione.' });
  if (commento != null && (typeof commento !== 'string' || commento.length > 1000)) {
    return res.status(400).json({ error: 'Il commento deve contenere al massimo 1000 caratteri.' });
  }
  if (azione === 'COMMENTO' && !String(commento || '').trim()) return res.status(400).json({ error: 'Inserisci un commento.' });
  const report = db.prepare('SELECT id, code, stato FROM reports WHERE id = ?').get(report_id);
  if (!report) return res.status(404).json({ error: 'Segnalazione non trovata.' });
  if (azione === 'MARCA_RISOLTO' && report.stato === 'RISOL') return res.status(409).json({ error: 'Segnalazione già chiusa.' });

  // Il commento e lo stato devono arrivare insieme anche in caso di errore SQLite.
  db.transaction(() => {
    db.prepare(`
      INSERT INTO report_updates (report_id, user_id, azione, commento)
      VALUES (?, ?, ?, ?)
    `).run(report_id, req.user.id, azione, commento || '');

    if (azione === 'MARCA_RISOLTO') db.prepare("UPDATE reports SET stato = 'RISOL' WHERE id = ?").run(report_id);
    if (azione === 'CONFERMA_PRESENTE') db.prepare("UPDATE reports SET stato = 'APERT' WHERE id = ?").run(report_id);
  })();

  res.json({ success: true });
});

export default router;
