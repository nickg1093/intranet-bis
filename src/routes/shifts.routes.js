import {submitCatalogReport} from '../services/shift-catalog-reports.service.js';
import { syncAutoRosterAfterCalendar } from '../services/shift-swaps.service.js';
import { rememberShiftColor } from '../services/user-preferences.js';
import { Router } from 'express';
import { validShiftColor } from '../../public/js/shift-colors.js';
import { randomUUID } from 'node:crypto';
import db from '../config/database.js';
import { ABSENCE_KINDS, addDays, holiday, minutes, sumTotals, validDate, validateShift } from '../services/shift-math.js';
import { shiftCatalog, shiftCatalogWarnings, shiftDetail, shiftTemplate } from '../services/shift-catalog.service.js';
import { allowanceRules, allowanceItems, allowanceIds, extrasOf, automaticExtras, totalsWithAllowances } from '../services/shift-allowances.service.js';
import { getDepartures } from '../services/gtfs.service.js';
import {authorization,requireCapability} from '../services/authorization-runtime.js';
import {ruleDates,projectRule,fromCatalog} from '../services/shift-recurrence.service.js';

const router = Router();
const calendarToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const allowed=(req,key)=>authorization.decide(req.user.id,key).effective;
const permissions=req=>Object.fromEntries(['read','detail','history','summary','insert','edit','series','delete'].map(k=>[k,allowed(req,'calendar.'+k)]).concat([['catalog',allowed(req,'catalog.read')],['report',allowed(req,'catalog.report')]]));
const denied=res=>res.status(403).json({error:'Operazione calendario non autorizzata.',code:'CAPABILITY_DENIED'});
const authorizedRange=(req,from,to)=>{const first=allowed(req,'calendar.history')?from:(from<calendarToday()?calendarToday():from);return first<=to?[first,to]:null;};
router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');res.set('X-Authorization-Revision',String(authorization.revision()));next();});
router.get('/access',(req,res)=>res.json({permissions:permissions(req),authorization_revision:authorization.revision()}));
router.use((req,res,next) => {
  if (['POST','PUT'].includes(req.method) && ['sickness','injury','law104','leave'].includes(req.body.kind))
    return res.status(400).json({ error:'Usa Assenza generica. Le causali specifiche non vengono più raccolte.' });
  next();
});
// Il catalogo e versionato nel codice; nessun nominativo del prospetto viene importato.
const catalogPeriods = () => [...new Set(shiftCatalog.map(item => item.valido_dal + '/' + item.valido_al))].sort().map(period => {
  const [from,to]=period.split('/');return {from,to};
});
router.get('/catalog', requireCapability('catalog.read'), (_req, res) => res.json({ items: shiftCatalog, allowances: allowanceRules, allowanceItems, periods:catalogPeriods(),
  validity: 'Le date di validità sono lette dai CSV. Orari, mezzi e cambi si riferiscono al prospetto valido per la data scelta.',
  unmatchedTrips: shiftCatalogWarnings.length }));
router.post('/catalog/reports',requireCapability('catalog.report'),(req,res,next)=>{try{res.json(submitCatalogReport(req.user,req.body));}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}});
router.get('/detail', requireCapability('calendar.detail'),requireCapability('catalog.read'),(req, res) => {
  const code = String(req.query.code || ''), date = String(req.query.date || '');
  if (!validDate(date) || !/^[A-Z0-9]{1,32}$/.test(code)) return res.status(400).json({ error: 'Turno o data non validi.' });
  if(date<calendarToday()&&!allowed(req,'calendar.history'))return denied(res);
  const detail = shiftDetail(code, date, getDepartures(date));
  if (!detail) return res.status(404).json({ error: 'Dettaglio non presente nel catalogo per questa data.' });
  res.set('Cache-Control','private, no-store').json(detail);
});
const columns = 'shift_date, code, kind, start_time, end_time, paid_minutes, break_start, break_end, note, extras_json, color';
const list = db.prepare('SELECT * FROM personal_shifts WHERE user_id = ? AND shift_date BETWEEN ? AND ? ORDER BY shift_date, start_time, id');
const own = db.prepare('SELECT * FROM personal_shifts WHERE id = ? AND user_id = ?');
const insert = db.prepare(`INSERT INTO personal_shifts (user_id, ${columns}, series_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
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
export function materializeRules(user, from, to) {
  const rules = db.prepare('SELECT * FROM shift_recurrence_rules WHERE user_id = ? AND start_date <= ? AND (until_date IS NULL OR until_date >= ?)').all(user.id, to, from);
  if (!rules.length) return 0;
  let unavailable=0;
  const exists = db.prepare('SELECT 1 FROM personal_shifts WHERE user_id = ? AND series_id = ? AND shift_date = ? LIMIT 1');
  const excepted = db.prepare('SELECT 1 FROM shift_recurrence_exceptions WHERE series_id = ? AND shift_date = ?');
  db.transaction(() => {
    for (const rule of rules) {
      const template = JSON.parse(rule.template_json);
      for (const date of ruleDates(rule,from,to)) {
        if (exists.get(user.id, rule.series_id, date) || excepted.get(rule.series_id, date)) continue;
        const dated = projectRule(rule,date,template);
        if(!dated){unavailable++;continue;}
        const adjusted = automaticExtras(dated, user, JSON.parse(dated.extras_json), JSON.parse(dated.extras_json).__auto===1);
        if (validateShift(adjusted)) insertShift(user.id, adjusted, rule.series_id);
      }
    }
  })();
  return unavailable;
}

router.get('/annual', requireCapability('calendar.summary'),(req, res) => {
  const year = String(req.query.year || '');
  if (!/^[1-9]\d{3}$/.test(year)) return res.status(400).json({error:'Anno non valido.'});
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const range=authorizedRange(req,from,to);
  const unavailable=range?materializeRules(req.user,...range):0;
  const items=(range?list.all(req.user.id,...range):[]).map(item => ({...item, extras:JSON.parse(item.extras_json)}));
  const byMonth = new Map();
  for (const item of items) {
    const month = item.shift_date.slice(0,7);
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(item);
  }
  const months = [...byMonth].map(([month, entries]) => ({date:`${month}-01`, totals:totalsWithAllowances(entries)}));
  res.set('Cache-Control','private, no-store').json({totals:totalsWithAllowances(items), months,
    item_count:items.length, unavailable_catalog_dates:unavailable,history_omitted:!allowed(req,'calendar.history')&&from<calendarToday(),permissions:permissions(req),authorization_revision:authorization.revision()});
});

router.get('/', (req, res) => {
  const from = String(req.query.from || ''), to = String(req.query.to || '');
  if (!validDate(from) || !validDate(to) || from > to || to > addDays(from, 93)) return res.status(400).json({ error: 'Intervallo non valido (massimo 93 giorni).' });
  const access=permissions(req);
  if(!access.read&&!(req.query.detail==='1'&&access.summary))return denied(res);
  const range=authorizedRange(req,from,to);
  const unavailable=range?materializeRules(req.user,...range):0;
  const items=range?list.all(req.user.id,...range):[];
  for (const item of items) { item.extras = JSON.parse(item.extras_json); item.extras_auto = item.extras.__auto === 1; delete item.extras.__auto; delete item.extras_json; }
  const totals=access.summary?totalsWithAllowances(items):null;
  // La scomposizione usa lo stesso calcolo del totale mensile: include i
  // conguagli negativi e attribuisce l'intero turno al giorno di servizio.
  let daily_totals;
  if (req.query.detail === '1'&&access.summary) {
    const byDate = new Map();
    for (const item of items) byDate.set(item.shift_date, [...(byDate.get(item.shift_date) || []), item]);
    daily_totals = [...byDate].map(([date, entries]) => {
      const dayTotals = totalsWithAllowances(entries);
      const causals = [...new Set(entries.map(item => item.kind === 'work' ? item.code : ABSENCE_KINDS[item.kind] || item.code))];
      // Solo note del calendario personale autenticato, senza accesso amministrativo.
      const notes=access.read&&access.detail?entries.filter(item=>item.note).map(item=>({code:item.code,text:item.note})):[];
      return { date, totals: dayTotals, causals:access.read?causals:[], notes, holiday: holiday(date) };
    });
  }
  const special_days = {};
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const feast = holiday(date);
    if (feast) special_days[date] = { holiday: feast };
  }
  const visibleItems=!access.read?[]:access.detail?items:items.map(({id,shift_date,code,kind,color,series_id})=>({id,shift_date,code,kind,color,series_id,detail_available:false}));
  res.json({ items:visibleItems, totals, daily_totals, unavailable_catalog_dates:unavailable, history_omitted:!access.history&&from<calendarToday(), regular_minutes: 390, permissions:access,authorization_revision:authorization.revision(),
    special_days,
    basis: 'Durata da inizio/fine; le ore retribuite seguono il prospetto. Il turno oltre mezzanotte appartiene al giorno di servizio iniziale. Notturno 22–05. Straordinario feriale e festivo distinti.' });
});

router.post('/', requireCapability('calendar.insert'),(req, res) => {
  if (!extrasOf(req.body)) return res.status(400).json({ error: 'Contatori del turno non validi.' });
  const shift = buildShift(req.body);
  if (!validateShift(shift) || !validShiftColor(shift.color)) return res.status(400).json({ error: 'Controlla data, orari, colore, ore retribuite e codice del turno.' });
  const step = req.body.interval_days == null || req.body.interval_days === '' ? 0 : Number(req.body.interval_days);
  const forever = req.body.repeat_forever === true;
  const until = forever ? shift.shift_date : req.body.until || shift.shift_date;
  if (!Number.isSafeInteger(step) || step < 0 || step > 366 || !validDate(until) || until < shift.shift_date ||
      (!forever && until > addDays(shift.shift_date, 366)) || (step === 0 && (until !== shift.shift_date || forever)) || (step > 0 && !forever && !req.body.until))
    return res.status(400).json({ error: 'Inserisci ogni quanti giorni ripetere (1–366) e scegli una data finale entro un anno oppure senza scadenza.' });
  if(shift.shift_date<calendarToday()&&!allowed(req,'calendar.history'))return denied(res);
  if(step>0&&!allowed(req,'calendar.series'))return denied(res);
  if (forever) {
    const series = randomUUID();
    const dated=req.body.follow_catalog===true&&shift.kind==='work' ? fromCatalog(shift,shift.shift_date) : shift;
    if(!dated||!validateShift(dated))return res.status(400).json({error:'Nessun prospetto valido per la data iniziale.'});
    const adjusted = automaticExtras(dated, req.user, req.body.extras, req.body.extras_auto);
    db.transaction(() => {
      db.prepare('INSERT INTO shift_recurrence_rules (series_id, user_id, start_date, interval_days, template_json, follow_catalog) VALUES (?, ?, ?, ?, ?, ?)')
        .run(series, req.user.id, shift.shift_date, step, JSON.stringify(adjusted), Number(req.body.follow_catalog === true && shift.kind === 'work'));
      insertShift(req.user.id, adjusted, series);
      rememberShiftColor(req.user.id, adjusted);
    })();
    syncAutoRosterAfterCalendar(req.user.id);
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
    rememberShiftColor(req.user.id, shift);
  })();
  syncAutoRosterAfterCalendar(req.user.id);
  res.status(201).json({ created: dates.length });
});

// One transaction covers rows, recurrence rules, exceptions and preferences.
// Exceptions are detached rows: subsequent series edits preserve their contents.
const exception = db.prepare('INSERT OR IGNORE INTO shift_recurrence_exceptions(series_id,shift_date) VALUES(?,?)');
const updateRow = db.prepare(`UPDATE personal_shifts SET shift_date=?,code=?,kind=?,start_time=?,end_time=?,paid_minutes=?,
  break_start=?,break_end=?,note=?,extras_json=?,color=?,series_id=? WHERE id=? AND user_id=?`);
function writeRow(userId, id, shift, seriesId) {
  return updateRow.run(shift.shift_date,shift.code,shift.kind,shift.start_time,shift.end_time,shift.paid_minutes,
    shift.break_start,shift.break_end,shift.note,shift.extras_json,shift.color,seriesId,id,userId).changes;
}
function rulesFor(userId, previous, scope) {
  if (scope === 'single') return [];
  const rules=db.prepare('SELECT * FROM shift_recurrence_rules WHERE user_id=? AND (until_date IS NULL OR until_date>=?)')
    .all(userId,previous.shift_date);
  return rules.filter(rule=>scope==='future' ? rule.series_id===previous.series_id : JSON.parse(rule.template_json).code===previous.code);
}
function firstOccurrence(rule, from) {
  const count=Math.max(0,Math.ceil((Date.parse(from+'T12:00:00Z')-Date.parse(rule.start_date+'T12:00:00Z'))/(rule.interval_days*86400000)));
  return addDays(rule.start_date,count*rule.interval_days);
}
function targetsFor(userId, previous, scope) {
  const condition=scope==='future' ? 'series_id=? AND shift_date>=?' : scope==='future_code' ? 'code=? AND shift_date>=?' : 'id=?';
  const params=scope==='future' ? [previous.series_id,previous.shift_date] : scope==='future_code' ? [previous.code,previous.shift_date] : [previous.id];
  return db.prepare('SELECT * FROM personal_shifts WHERE user_id=? AND '+condition).all(userId,...params);
}
router.put('/:id', requireCapability('calendar.edit'),(req,res)=>{
  const id=Number(req.params.id), scope=req.body.scope || 'single';
  if(!Number.isSafeInteger(id)||id<1) return res.status(400).json({error:'Turno non valido.'});
  const previous=own.get(id,req.user.id);
  if(!previous) return res.status(404).json({error:'Turno non trovato.'});
  const shift=buildShift(req.body), follows=req.body.follow_catalog===true && shift.kind==='work';
  if(!validateShift(shift)||!validShiftColor(shift.color)||!extrasOf(req.body)||!['single','future','future_code'].includes(scope)||
    (scope==='future' && !previous.series_id)) return res.status(400).json({error:'Modifica non valida.'});
  if((previous.shift_date<calendarToday()||shift.shift_date<calendarToday())&&!allowed(req,'calendar.history'))return denied(res);
  if(scope!=='single'&&!allowed(req,'calendar.series'))return denied(res);
  if(scope!=='single' && shift.shift_date!==previous.shift_date)
    return res.status(400).json({error:'Per modificare la data di più turni, cambia le singole date.'});
  const targets=targetsFor(req.user.id,previous,scope), rules=rulesFor(req.user.id,previous,scope);
  const dated=date=>automaticExtras(follows ? fromCatalog(shift,date) : {...shift,shift_date:date},req.user,req.body.extras,req.body.extras_auto);
  const entries=targets.map(target=>({target,shift:dated(scope==='single'?shift.shift_date:target.shift_date)}));
  // Validate the first future occurrence too, even if never materialized.
  const ruleEntries=rules.map(rule=>({rule,start:firstOccurrence(rule,previous.shift_date)}))
    .filter(({rule,start})=>!rule.until_date||start<=rule.until_date)
    .map(entry=>({...entry,shift:dated(entry.start)}));
  if([...entries,...ruleEntries].some(entry=>!entry.shift||!validateShift(entry.shift)))
    return res.status(400).json({error:'Nessun prospetto valido per una delle date. Nessun turno è stato modificato.'});
  db.transaction(()=>{
    const replacements=new Map();
    for(const {rule,start,shift:template} of ruleEntries) {
      const nextSeries=randomUUID();replacements.set(rule.series_id,nextSeries);
      db.prepare('UPDATE shift_recurrence_rules SET until_date=? WHERE series_id=? AND user_id=?')
        .run(addDays(previous.shift_date,-1),rule.series_id,req.user.id);
      db.prepare(`INSERT INTO shift_recurrence_rules(series_id,user_id,start_date,interval_days,until_date,template_json,follow_catalog)
        VALUES(?,?,?,?,?,?,?)`).run(nextSeries,req.user.id,start,rule.interval_days,rule.until_date,JSON.stringify(template),Number(follows));
      db.prepare(`INSERT INTO shift_recurrence_exceptions(series_id,shift_date)
        SELECT ?,shift_date FROM shift_recurrence_exceptions WHERE series_id=? AND shift_date>=?`)
        .run(nextSeries,rule.series_id,previous.shift_date);
    }
    for(const {target,shift:entry} of entries) {
      let series=target.series_id;
      if(scope==='single' && series) {
        if(db.prepare('SELECT 1 FROM shift_recurrence_rules WHERE series_id=?').get(series))exception.run(series,target.shift_date);
        series=null;
      } else if(replacements.has(series)) series=replacements.get(series);
      writeRow(req.user.id,target.id,entry,series);
    }
    rememberShiftColor(req.user.id,shift);
  })();
  syncAutoRosterAfterCalendar(req.user.id);
  res.json({updated:entries.length});
});
router.delete('/:id',requireCapability('calendar.delete'),(req,res)=>{
  const id=Number(req.params.id),scope=String(req.query.scope||'single');
  if(!Number.isSafeInteger(id)||id<1||!['single','future','future_code'].includes(scope))
    return res.status(400).json({error:'Richiesta non valida.'});
  const previous=own.get(id,req.user.id);
  if(!previous)return res.status(404).json({error:'Turno non trovato.'});
  if(previous.shift_date<calendarToday()&&!allowed(req,'calendar.history'))return denied(res);
  if(scope!=='single'&&!allowed(req,'calendar.series'))return denied(res);
  if(scope==='future'&&!previous.series_id)return res.status(400).json({error:'Il turno non appartiene a una serie.'});
  const deleted=db.transaction(()=>{
    for(const rule of rulesFor(req.user.id,previous,scope))
      db.prepare('UPDATE shift_recurrence_rules SET until_date=? WHERE series_id=? AND user_id=?')
        .run(addDays(previous.shift_date,-1),rule.series_id,req.user.id);
    const targets=targetsFor(req.user.id,previous,scope);
    for(const target of targets) {
      if(target.series_id && db.prepare('SELECT 1 FROM shift_recurrence_rules WHERE series_id=?').get(target.series_id))
        exception.run(target.series_id,target.shift_date);
      db.prepare('DELETE FROM personal_shifts WHERE id=? AND user_id=?').run(target.id,req.user.id);
    }
    return targets.length;
  })();
  syncAutoRosterAfterCalendar(req.user.id);
  res.json({deleted});
});
export default router;
