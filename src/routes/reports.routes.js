import { Router } from 'express';
import { randomInt } from 'node:crypto';
import db from '../config/database.js';
import { readFileSync } from 'node:fs';

const router = Router();

const ANOMALIE_STANDARD = {};
const rows = readFileSync(new URL('../../resources/report-categories.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
if (rows.shift()?.trim() !== 'ambito;anomalia') throw new Error('Intestazione categorie segnalazioni non valida');
for (const row of rows) {
  const divider = row.indexOf(';');
  const area = row.slice(0, divider).trim();
  const anomaly = row.slice(divider + 1).trim();
  if (divider < 1 || !area || !anomaly || area.length > 80 || anomaly.length > 120) throw new Error('Categoria segnalazione non valida');
  (ANOMALIE_STANDARD[area] ||= []).push(anomaly);
}

router.get('/standard-options', (req, res) => {
  res.json(ANOMALIE_STANDARD);
});

router.get('/boat/:boatId', (req, res) => {
  const reports = db.prepare(`
    SELECT r.*, u.nome || ' ' || u.cognome AS autore_nome, u.matricola AS autore_matricola
    FROM reports r
    JOIN users u ON r.user_id = u.id
    WHERE r.boat_id = ?
    ORDER BY r.created_at DESC
  `).all(req.params.boatId);

  const stmtUpdates = db.prepare(`
    SELECT ru.*, u.nome || ' ' || u.cognome AS autore_nome, u.matricola AS autore_matricola
    FROM report_updates ru
    JOIN users u ON ru.user_id = u.id
    WHERE ru.report_id = ?
    ORDER BY ru.created_at ASC
  `);

  const enriched = reports.map(r => ({
    ...r,
    updates: stmtUpdates.all(r.id)
  }));

  res.json(enriched);
});

router.post('/create', (req, res) => {
  const { boat_id, ambito, descrizione_std, dettaglio } = req.body;

  if (!boat_id || !ambito || !descrizione_std) {
    return res.status(400).json({ error: 'Selezionare imbarcazione, ambito ed anomalia.' });
  }

  const boatId = Number(boat_id);
  if (!Number.isSafeInteger(boatId) || boatId < 1) {
    return res.status(400).json({ error: 'Imbarcazione non valida.' });
  }
  if (!db.prepare('SELECT 1 FROM boats WHERE id = ?').get(boatId)) return res.status(404).json({ error: 'Imbarcazione non trovata.' });
  if (!ANOMALIE_STANDARD[ambito]?.includes(descrizione_std)) {
    return res.status(400).json({ error: 'Selezionare un ambito e un’anomalia dall’elenco.' });
  }
  if (dettaglio != null && (typeof dettaglio !== 'string' || dettaglio.length > 1000)) {
    return res.status(400).json({ error: 'Le note possono contenere al massimo 1000 caratteri.' });
  }

  const code = 'SEG-' + new Date().getFullYear() + '-' + randomInt(100000, 1000000);

  const stmt = db.prepare(`
    INSERT INTO reports (code, boat_id, user_id, ambitos, descrizione_std, dettaglio, stato)
    VALUES (?, ?, ?, ?, ?, ?, 'APERT')
  `);

  const info = stmt.run(code, boatId, req.user.id, ambito, descrizione_std, dettaglio || '');
  res.json({ success: true, code, report_id: info.lastInsertRowid });
});

router.post('/update', (req, res) => {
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
  const report = db.prepare('SELECT id, code FROM reports WHERE id = ?').get(report_id);
  if (!report) return res.status(404).json({ error: 'Segnalazione non trovata.' });

  db.prepare(`
    INSERT INTO report_updates (report_id, user_id, azione, commento)
    VALUES (?, ?, ?, ?)
  `).run(report_id, req.user.id, azione, commento || '');

  if (azione === 'MARCA_RISOLTO') {
    db.prepare(`UPDATE reports SET stato = 'RISOL' WHERE id = ?`).run(report_id);
  } else if (azione === 'CONFERMA_PRESENTE') {
    // Confermare la persistenza lascia invariata una chiusura già verificata.
    db.prepare("UPDATE reports SET stato = 'APERT' WHERE id = ? AND stato = 'APERT'").run(report_id);
  }

  res.json({ success: true });
});

export default router;
