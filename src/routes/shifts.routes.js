import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import db from '../config/database.js';
import { addDays, sumTotals, validDate, validateShift } from '../services/shift-math.js';

const router = Router();
// Il catalogo e versionato nel codice; nessun nominativo del prospetto viene importato.
const catalogRows = readFileSync(new URL('../../resources/shift-catalog.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
if (catalogRows.shift() !== 'linea;codice;inizio;fine;ore_retribuite;pausa_inizio;pausa_fine;valido_dal;valido_al;fonte') throw new Error('Catalogo turni non valido');
const catalog = catalogRows.map(row => {
  const parts = row.split(';');
  if (parts.length !== 10 || !validDate(parts[7]) || !validDate(parts[8]) || parts[7] > parts[8]) throw new Error('Riga catalogo turni non valida');
  return Object.fromEntries(['linea', 'codice', 'inizio', 'fine', 'ore_retribuite', 'pausa_inizio', 'pausa_fine', 'valido_dal', 'valido_al', 'fonte'].map((key, i) => [key, parts[i]]));
});
router.get('/catalog', (req, res) => res.json({ items: catalog, validity: 'Date iniziali da confermare; modificabili nel CSV.' }));
const columns = 'shift_date, code, start_time, end_time, paid_minutes, break_start, break_end, note';
const list = db.prepare('SELECT * FROM personal_shifts WHERE user_id = ? AND shift_date BETWEEN ? AND ? ORDER BY shift_date, start_time, id');
const own = db.prepare('SELECT * FROM personal_shifts WHERE id = ? AND user_id = ?');
const insert = db.prepare(`INSERT INTO personal_shifts (user_id, ${columns}, series_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

router.get('/', (req, res) => {
  const from = String(req.query.from || ''), to = String(req.query.to || '');
  if (!validDate(from) || !validDate(to) || from > to || to > addDays(from, 93)) return res.status(400).json({ error: 'Intervallo non valido (massimo 93 giorni).' });
  const items = list.all(req.user.id, from, to);
  res.json({ items, totals: sumTotals(items), regular_minutes: 390,
    basis: 'Ore retribuite inserite dal prospetto; straordinario oltre la soglia giornaliera impostata. Le fasce richiedono orari delle pause quando le ore retribuite sono inferiori alla presenza.' });
});

router.post('/', (req, res) => {
  const shift = { shift_date: req.body.shift_date, code: req.body.code, start_time: req.body.start_time,
    end_time: req.body.end_time, paid_minutes: Number(req.body.paid_minutes), break_start: req.body.break_start || null, break_end: req.body.break_end || null,
    note: req.body.note || '' };
  if (!validateShift(shift)) return res.status(400).json({ error: 'Controlla data, orari, pausa e codice del turno.' });
  const repeat = req.body.repeat || 'none';
  const until = req.body.until || shift.shift_date;
  if (!['none', 'daily', 'weekly'].includes(repeat) || !validDate(until) || until < shift.shift_date ||
      until > addDays(shift.shift_date, 366)) return res.status(400).json({ error: 'Ripetizione non valida (massimo un anno).' });
  const step = repeat === 'daily' ? 1 : repeat === 'weekly' ? 7 : 0;
  const dates = [];
  for (let date = shift.shift_date; date <= until; date = addDays(date, step)) {
    dates.push(date);
    if (!step) break;
  }
  const series = dates.length > 1 ? randomUUID() : null;
  db.transaction(() => {
    for (const date of dates) insert.run(req.user.id, date, shift.code, shift.start_time, shift.end_time, shift.paid_minutes,
      shift.break_start, shift.break_end, shift.note, series);
  })();
  res.status(201).json({ created: dates.length });
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Turno non valido.' });
  const previous = own.get(id, req.user.id);
  if (!previous) return res.status(404).json({ error: 'Turno non trovato.' });
  const shift = { ...previous, shift_date: req.body.shift_date, code: req.body.code, start_time: req.body.start_time,
    end_time: req.body.end_time, paid_minutes: Number(req.body.paid_minutes), break_start: req.body.break_start || null, break_end: req.body.break_end || null,
    note: req.body.note || '' };
  const scope = req.body.scope || 'single';
  if (!validateShift(shift) || !['single', 'future', 'future_code'].includes(scope) ||
      (scope === 'future' && !previous.series_id)) return res.status(400).json({ error: 'Modifica non valida.' });
  if (scope !== 'single' && shift.shift_date !== previous.shift_date) return res.status(400).json({ error: 'Per modificare la data di più turni, cambia le singole date.' });
  const condition = scope === 'future' ? 'series_id = ? AND shift_date >= ?' : scope === 'future_code' ? 'code = ? AND shift_date >= ?' : 'id = ?';
  const params = scope === 'future' ? [previous.series_id, previous.shift_date] : scope === 'future_code' ? [previous.code, previous.shift_date] : [id];
  const result = db.prepare(`UPDATE personal_shifts SET code = ?, start_time = ?, end_time = ?, paid_minutes = ?, break_start = ?, break_end = ?, note = ?,
    shift_date = CASE WHEN ? = 'single' THEN ? ELSE shift_date END WHERE user_id = ? AND ${condition}`)
    .run(shift.code, shift.start_time, shift.end_time, shift.paid_minutes, shift.break_start, shift.break_end, shift.note,
      scope, shift.shift_date, req.user.id, ...params);
  res.json({ updated: result.changes });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id), scope = String(req.query.scope || 'single');
  if (!Number.isSafeInteger(id) || id < 1 || !['single', 'future', 'future_code'].includes(scope)) return res.status(400).json({ error: 'Richiesta non valida.' });
  const previous = own.get(id, req.user.id);
  if (!previous) return res.status(404).json({ error: 'Turno non trovato.' });
  const result = scope === 'future_code'
    ? db.prepare('DELETE FROM personal_shifts WHERE user_id = ? AND code = ? AND shift_date >= ?').run(req.user.id, previous.code, previous.shift_date)
    : scope === 'future' && previous.series_id
    ? db.prepare('DELETE FROM personal_shifts WHERE user_id = ? AND series_id = ? AND shift_date >= ?').run(req.user.id, previous.series_id, previous.shift_date)
    : db.prepare('DELETE FROM personal_shifts WHERE user_id = ? AND id = ?').run(req.user.id, id);
  res.json({ deleted: result.changes });
});

export default router;
