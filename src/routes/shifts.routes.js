import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import db from '../config/database.js';
import { ABSENCE_KINDS, addDays, holiday, minutes, sumTotals, validDate, validateShift } from '../services/shift-math.js';
import { shiftCatalog, shiftCatalogWarnings, shiftDetail, shiftTemplate } from '../services/shift-catalog.service.js';
import { allowanceRules, allowanceItems, allowanceIds, suggestedAllowances } from '../services/shift-allowances.service.js';
import { getDepartures } from '../services/gtfs.service.js';

const router = Router();
router.use((req,res,next) => {
  if (['POST','PUT'].includes(req.method) && ['sickness','injury','law104','leave'].includes(req.body.kind))
    return res.status(400).json({ error:'Usa Assenza generica. Le causali specifiche non vengono più raccolte.' });
  next();
});
// Il catalogo e versionato nel codice; nessun nominativo del prospetto viene importato.
const catalogPeriods = [...new Set(shiftCatalog.map(item => item.valido_dal + '/' + item.valido_al))].sort().map(period => {
  const [from,to]=period.split('/');return {from,to};
});
router.get('/catalog', (_req, res) => res.json({ items: shiftCatalog, allowances: allowanceRules, allowanceItems, periods:catalogPeriods,
  validity: 'Le date di validità sono lette dai CSV. Orari, mezzi e cambi si riferiscono al prospetto valido per la data scelta.',
  unmatchedTrips: shiftCatalogWarnings.length }));
router.get('/detail', (req, res) => {
  const code = String(req.query.code || ''), date = String(req.query.date || '');
  if (!validDate(date) || !/^[A-Z0-9]{1,32}$/.test(code)) return res.status(400).json({ error: 'Turno o data non validi.' });
  const detail = shiftDetail(code, date, getDepartures(date));
  if (!detail) return res.status(404).json({ error: 'Dettaglio non presente nel catalogo per questa data.' });
  res.set('Cache-Control', 'private, max-age=300').json(detail);
});
const columns = 'shift_date, code, kind, start_time, end_time, paid_minutes, break_start, break_end, note, extras_json, color';
const list = db.prepare('SELECT * FROM personal_shifts WHERE user_id = ? AND shift_date BETWEEN ? AND ? ORDER BY shift_date, start_time, id');
const own = db.prepare('SELECT * FROM personal_shifts WHERE id = ? AND user_id = ?');
const insert = db.prepare(`INSERT INTO personal_shifts (user_id, ${columns}, series_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const extraKeys = [...allowanceIds];
const colors = new Set(['blue', 'green', 'amber', 'violet', 'rose', 'slate']);
function extrasOf(body) {
  if (body.extras_auto != null && typeof body.extras_auto !== 'boolean') return null;
  const supplied=body.extras;
  if (supplied != null && (typeof supplied!=='object' || Array.isArray(supplied) ||
      Object.keys(supplied).some(key=>!allowanceIds.has(key)))) return null;
  const extras=Object.fromEntries(extraKeys.map(key=>[key,Number(supplied?.[key]??0)]));
  return Object.values(extras).every(value=>Number.isSafeInteger(value)&&(value===0||value===1))?extras:null;
}
function buildShift(body) {
  const kind = body.kind || 'work';
  const start = minutes(body.start_time), end = minutes(body.end_time);
  const duration = start == null || end == null || start === end ? NaN : (end <= start ? end + 1440 : end) - start;
  // Un turno personale può esistere anche senza codice GTFS o catalogo.
  const timed = kind === 'work' || kind === 'missed_rest';
  return { shift_date: body.shift_date, kind, code: timed ? (String(body.code || '').trim() || (kind === 'missed_rest' ? 'Mancato riposo' : 'Turno libero')) : ABSENCE_KINDS[kind],
    start_time: timed ? body.start_time : '00:00', end_time: timed ? body.end_time : '00:00',
    paid_minutes: timed ? body.paid_minutes === '' || body.paid_minutes == null ? duration : Number(body.paid_minutes) : 0,
    break_start: null, break_end: null, note: body.note || '', color: body.color || 'blue',
    extras_json: JSON.stringify(timed ? extrasOf(body) : extrasOf({})) };
}

function insertShift(userId, entry, seriesId) {
  return insert.run(userId, entry.shift_date, entry.code, entry.kind, entry.start_time, entry.end_time,
    entry.paid_minutes, entry.break_start, entry.break_end, entry.note, entry.extras_json, entry.color, seriesId);
}

// Le serie senza fine vengono espanse solo nell'intervallo richiesto. Così il
// calendario resta utilizzabile nel tempo senza generare infiniti record.
function materializeRules(user, from, to) {
  const rules = db.prepare('SELECT * FROM shift_recurrence_rules WHERE user_id = ? AND start_date <= ? AND (until_date IS NULL OR until_date >= ?)').all(user.id, to, from);
  if (!rules.length) return;
  const exists = db.prepare('SELECT 1 FROM personal_shifts WHERE user_id = ? AND series_id = ? AND shift_date = ? LIMIT 1');
  const excepted = db.prepare('SELECT 1 FROM shift_recurrence_exceptions WHERE series_id = ? AND shift_date = ?');
  const ms = date => Date.parse(`${date}T12:00:00Z`);
  db.transaction(() => {
    for (const rule of rules) {
      const template = JSON.parse(rule.template_json);
      const count = Math.max(0, Math.ceil((ms(from) - ms(rule.start_date)) / (rule.interval_days * 86400000)));
      for (let date = addDays(rule.start_date, count * rule.interval_days); date <= to && (!rule.until_date || date <= rule.until_date); date = addDays(date, rule.interval_days)) {
        if (exists.get(user.id, rule.series_id, date) || excepted.get(rule.series_id, date)) continue;
        const dated = rule.follow_catalog ? fromCatalog(template, date) || { ...template, shift_date: date } : { ...template, shift_date: date };
        const adjusted = automaticExtras(dated, user, JSON.parse(dated.extras_json), JSON.parse(dated.extras_json).__auto===1);
        if (validateShift(adjusted)) insertShift(user.id, adjusted, rule.series_id);
      }
    }
  })();
}
function automaticExtras(shift,user,supplied=null,mode=null) {
  if (!shift || shift.kind !== 'work') return shift;
  const previous=JSON.parse(shift.extras_json);
  const automatic=mode===true || (mode==null && (supplied == null || previous.__auto===1));
  if(automatic) {
    const flags=suggestedAllowances({code:shift.code,date:shift.shift_date,
      qualification:user.professional_role,paidMinutes:shift.paid_minutes,
      template:shiftTemplate(shift.code,shift.shift_date)});
    return {...shift,extras_json:JSON.stringify({...flags,__auto:1})};
  }
  const flags=Object.fromEntries(extraKeys.map(key=>[key,Number(supplied?.[key]??previous[key]??0)]));
  return {...shift,extras_json:JSON.stringify({...flags,__auto:0})};
}
function fromCatalog(shift, date) {
  const template = shiftTemplate(shift.code, date);
  if (!template) return null;
  return { ...shift, shift_date: date, start_time: template.inizio, end_time: template.fine,
    paid_minutes: minutes(template.ore_retribuite) };
}

router.get('/', (req, res) => {
  const from = String(req.query.from || ''), to = String(req.query.to || '');
  if (!validDate(from) || !validDate(to) || from > to || to > addDays(from, 93)) return res.status(400).json({ error: 'Intervallo non valido (massimo 93 giorni).' });
  materializeRules(req.user, from, to);
  const items = list.all(req.user.id, from, to);
  for (const item of items) { item.extras = JSON.parse(item.extras_json); item.extras_auto = item.extras.__auto === 1; delete item.extras.__auto; delete item.extras_json; }
  const totals = sumTotals(items);
  for (const key of extraKeys) totals[key] = new Set(items.filter(item=>item.extras[key]).map(item=>item.shift_date)).size;
  // La scomposizione usa lo stesso calcolo del totale mensile: include i
  // conguagli negativi e attribuisce l'intero turno al giorno di servizio.
  let daily_totals;
  if (req.query.detail === '1') {
    const byDate = new Map();
    for (const item of items) byDate.set(item.shift_date, [...(byDate.get(item.shift_date) || []), item]);
    daily_totals = [...byDate].map(([date, entries]) => {
      const dayTotals = sumTotals(entries);
      for (const key of extraKeys) dayTotals[key] = Number(entries.some(item => item.extras[key]));
      const causals = [...new Set(entries.map(item => item.kind === 'work' ? item.code : ABSENCE_KINDS[item.kind] || item.code))];
      // Solo note del calendario personale autenticato, senza accesso amministrativo.
      const notes = entries.filter(item => item.note).map(item => ({ code:item.code, text:item.note }));
      return { date, totals: dayTotals, causals, notes };
    });
  }
  const special_days = {};
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const feast = holiday(date);
    if (feast) special_days[date] = { holiday: feast };
  }
  res.json({ items, totals, daily_totals, regular_minutes: 390,
    special_days,
    basis: 'Durata da inizio/fine; se inferiore, prevalgono le ore retribuite del prospetto. Il turno oltre mezzanotte appartiene al giorno di servizio iniziale. Notturno 22–05 dall’intervallo. Saldo straordinario = ore oltre 6h30 meno ore mancanti a 6h30 e riposi compensativi; straordinario feriale e festivo distinti.' });
});

router.post('/', (req, res) => {
  if (!extrasOf(req.body)) return res.status(400).json({ error: 'Contatori del turno non validi.' });
  const shift = buildShift(req.body);
  if (!validateShift(shift) || !colors.has(shift.color)) return res.status(400).json({ error: 'Controlla data, orari, colore, ore retribuite e codice del turno.' });
  const step = req.body.interval_days == null || req.body.interval_days === '' ? 0 : Number(req.body.interval_days);
  const forever = req.body.repeat_forever === true;
  const until = forever ? shift.shift_date : req.body.until || shift.shift_date;
  if (!Number.isSafeInteger(step) || step < 0 || step > 366 || !validDate(until) || until < shift.shift_date ||
      (!forever && until > addDays(shift.shift_date, 366)) || (step === 0 && (until !== shift.shift_date || forever)) || (step > 0 && !forever && !req.body.until))
    return res.status(400).json({ error: 'Inserisci ogni quanti giorni ripetere (1–366) e scegli una data finale entro un anno oppure senza scadenza.' });
  if (forever) {
    const series = randomUUID();
    const adjusted = automaticExtras(shift, req.user, req.body.extras, req.body.extras_auto);
    db.transaction(() => {
      db.prepare('INSERT INTO shift_recurrence_rules (series_id, user_id, start_date, interval_days, template_json, follow_catalog) VALUES (?, ?, ?, ?, ?, ?)')
        .run(series, req.user.id, shift.shift_date, step, JSON.stringify(adjusted), Number(req.body.follow_catalog === true));
      insertShift(req.user.id, adjusted, series);
    })();
    return res.status(201).json({ created: 1, series_id: series, repeats: 'without_end' });
  }
  const dates = [];
  for (let date = shift.shift_date; date <= until; date = addDays(date, step)) {
    dates.push(date);
    if (!step) break;
  }
  const followCatalog = req.body.follow_catalog === true && shift.kind === 'work';
  const entries = dates.map(date => {
    const dated = followCatalog ? fromCatalog(shift, date) : { ...shift, shift_date: date };
    return dated && automaticExtras(dated, req.user, req.body.extras, req.body.extras_auto);
  });
  const invalidDate = dates[entries.findIndex(entry => !entry || !validateShift(entry))];
  if (invalidDate) return res.status(400).json({ error: `Il catalogo non contiene un orario valido per ${invalidDate}. Correggi le date di validità o disattiva l'adattamento automatico.` });
  const series = dates.length > 1 ? randomUUID() : null;
  db.transaction(() => {
    for (const entry of entries) insertShift(req.user.id, entry, series);
  })();
  res.status(201).json({ created: dates.length });
});

router.put('/:id', (req, res) => {
  if (!extrasOf(req.body)) return res.status(400).json({ error: 'Contatori del turno non validi.' });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Turno non valido.' });
  const previous = own.get(id, req.user.id);
  if (!previous) return res.status(404).json({ error: 'Turno non trovato.' });
  const shift = buildShift(req.body);
  const scope = req.body.scope || 'single';
  if (!validateShift(shift) || !colors.has(shift.color) || !['single', 'future', 'future_code'].includes(scope) ||
      (scope === 'future' && !previous.series_id)) return res.status(400).json({ error: 'Modifica non valida.' });
  if (scope !== 'single' && shift.shift_date !== previous.shift_date) return res.status(400).json({ error: 'Per modificare la data di più turni, cambia le singole date.' });
  const rule = previous.series_id && db.prepare('SELECT * FROM shift_recurrence_rules WHERE series_id = ? AND user_id = ?').get(previous.series_id, req.user.id);
  if (rule && scope === 'future') {
    const adjusted = automaticExtras(req.body.follow_catalog === true ? fromCatalog(shift, shift.shift_date) || shift : shift, req.user, req.body.extras, req.body.extras_auto);
    const nextSeries = randomUUID();
    db.transaction(() => {
      db.prepare('UPDATE shift_recurrence_rules SET until_date = ? WHERE series_id = ?').run(addDays(previous.shift_date, -1), rule.series_id);
      db.prepare('DELETE FROM personal_shifts WHERE user_id = ? AND series_id = ? AND shift_date >= ?').run(req.user.id, rule.series_id, previous.shift_date);
      db.prepare('INSERT INTO shift_recurrence_rules (series_id, user_id, start_date, interval_days, until_date, template_json, follow_catalog) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(nextSeries, req.user.id, previous.shift_date, rule.interval_days, rule.until_date, JSON.stringify(adjusted), Number(req.body.follow_catalog === true));
      insertShift(req.user.id, adjusted, nextSeries);
    })();
    return res.json({ updated: 1, series_id: nextSeries });
  }
  if (rule && scope === 'single' && shift.shift_date !== previous.shift_date)
    db.prepare('INSERT OR IGNORE INTO shift_recurrence_exceptions (series_id, shift_date) VALUES (?, ?)').run(rule.series_id, previous.shift_date);
  const condition = scope === 'future' ? 'series_id = ? AND shift_date >= ?' : scope === 'future_code' ? 'code = ? AND shift_date >= ?' : 'id = ?';
  const params = scope === 'future' ? [previous.series_id, previous.shift_date] : scope === 'future_code' ? [previous.code, previous.shift_date] : [id];
  if (req.body.follow_catalog === true) {
    if (shift.kind !== 'work') return res.status(400).json({ error: 'L’adattamento al catalogo è disponibile solo per turni di lavoro.' });
    const targets = db.prepare(`SELECT id, shift_date FROM personal_shifts WHERE user_id = ? AND ${condition}`).all(req.user.id, ...params);
    const entries = targets.map(target => ({ id: target.id, shift: automaticExtras(fromCatalog(shift, scope === 'single' ? shift.shift_date : target.shift_date), req.user, req.body.extras, req.body.extras_auto) }));
    const missing = entries.find(entry => !entry.shift || !validateShift(entry.shift));
    if (missing) return res.status(400).json({ error: `Nessun prospetto valido per ${scope === 'single' ? shift.shift_date : targets.find(target => target.id === missing.id)?.shift_date}. Nessun turno è stato modificato.` });
    const update = db.prepare('UPDATE personal_shifts SET shift_date = ?, code = ?, kind = ?, start_time = ?, end_time = ?, paid_minutes = ?, note = ?, extras_json = ?, color = ? WHERE id = ? AND user_id = ?');
    db.transaction(() => {
      for (const entry of entries) update.run(entry.shift.shift_date, entry.shift.code, entry.shift.kind,
        entry.shift.start_time, entry.shift.end_time, entry.shift.paid_minutes, entry.shift.note, entry.shift.extras_json, entry.shift.color, entry.id, req.user.id);
    })();
    return res.json({ updated: entries.length });
  }
  const adjusted = automaticExtras(shift, req.user, req.body.extras, req.body.extras_auto);
  const result = db.prepare(`UPDATE personal_shifts SET code = ?, kind = ?, start_time = ?, end_time = ?, paid_minutes = ?, break_start = ?, break_end = ?, note = ?, extras_json = ?, color = ?,
    shift_date = CASE WHEN ? = 'single' THEN ? ELSE shift_date END WHERE user_id = ? AND ${condition}`)
    .run(adjusted.code, adjusted.kind, adjusted.start_time, adjusted.end_time, adjusted.paid_minutes, adjusted.break_start, adjusted.break_end, adjusted.note, adjusted.extras_json, adjusted.color,
      scope, shift.shift_date, req.user.id, ...params);
  res.json({ updated: result.changes });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id), scope = String(req.query.scope || 'single');
  if (!Number.isSafeInteger(id) || id < 1 || !['single', 'future', 'future_code'].includes(scope)) return res.status(400).json({ error: 'Richiesta non valida.' });
  const previous = own.get(id, req.user.id);
  if (!previous) return res.status(404).json({ error: 'Turno non trovato.' });
  const rule = previous.series_id && db.prepare('SELECT * FROM shift_recurrence_rules WHERE series_id = ? AND user_id = ?').get(previous.series_id, req.user.id);
  if (rule && scope === 'future') {
    const deleted = db.transaction(() => {
      db.prepare('UPDATE shift_recurrence_rules SET until_date = ? WHERE series_id = ?').run(addDays(previous.shift_date, -1), rule.series_id);
      return db.prepare('DELETE FROM personal_shifts WHERE user_id = ? AND series_id = ? AND shift_date >= ?').run(req.user.id, rule.series_id, previous.shift_date).changes;
    })();
    return res.json({ deleted });
  }
  if (rule && scope === 'single') db.prepare('INSERT OR IGNORE INTO shift_recurrence_exceptions (series_id, shift_date) VALUES (?, ?)').run(rule.series_id, previous.shift_date);
  const result = scope === 'future_code'
    ? db.prepare('DELETE FROM personal_shifts WHERE user_id = ? AND code = ? AND shift_date >= ?').run(req.user.id, previous.code, previous.shift_date)
    : scope === 'future' && previous.series_id
    ? db.prepare('DELETE FROM personal_shifts WHERE user_id = ? AND series_id = ? AND shift_date >= ?').run(req.user.id, previous.series_id, previous.shift_date)
    : db.prepare('DELETE FROM personal_shifts WHERE user_id = ? AND id = ?').run(req.user.id, id);
  res.json({ deleted: result.changes });
});

export default router;
