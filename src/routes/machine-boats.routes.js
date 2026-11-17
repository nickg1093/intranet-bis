import { Router } from 'express';
import db from '../config/database.js';
import { requireAdmin } from '../middleware/auth.js';
import { getDepartures } from '../services/gtfs.service.js';
import { addDays, validDate } from '../services/shift-math.js';
import { getTideData } from '../services/tide.service.js';
import { transitAlerts } from '../services/schedule-transit.service.js';

const router = Router();
const list = db.prepare(`SELECT mb.service_date, mb.machine_code, mb.boat_id, mb.updated_at,
  b.nome, b.soglia_tronchetto, u.nome AS editor_nome, u.cognome AS editor_cognome
  FROM machine_boats mb JOIN boats b ON b.id = mb.boat_id
  JOIN users u ON u.id = mb.updated_by WHERE mb.service_date = ? ORDER BY mb.machine_code`);
const allForDay = db.prepare(`SELECT mb.service_date, mb.machine_code, b.id, b.nome, b.soglia_tronchetto, b.soglia_guglie
  FROM machine_boats mb JOIN boats b ON b.id = mb.boat_id WHERE mb.service_date = ?`);
let alertCache = null;
const dateOrError = req => String(req.query.date || req.body?.service_date || '');
// La mappa e l'elenco ricevono solo gli identificativi delle corse critiche.
// I trasferimenti a vuoto non hanno un elemento da selezionare sulla mappa.
const tripAlerts = data => data.items.filter(item => item.kind === 'corsa').map(item => ({
  serviceDate: item.serviceDate, tripId: item.tripId, location: item.location,
  status: item.status, threshold: item.threshold, action: item.action, continuity: item.continuity,
  direction: item.direction
}));
const compactAlerts = data => ({ ...data, items: data.items.slice(0, 1), tripAlerts: tripAlerts(data) });
const detailedAlerts = data => ({ ...data, items: data.items.slice(0, 8), tripAlerts: tripAlerts(data) });

router.get('/alerts', async (req, res) => {
  if (alertCache && Date.now() - alertCache.at < 55_000) {
    return res.json(req.query.detail === '1' ? detailedAlerts(alertCache.data) : compactAlerts(alertCache.data));
  }
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const dates = [addDays(date, -1), date, addDays(date, 1)];
  const schedules = dates.map(getDepartures).filter(schedule => schedule.available);
  const assigned = new Map(dates.flatMap(day => allForDay.all(day))
    .map(row => [`${row.service_date}:${row.machine_code}`, row]));
  const tide = await getTideData();
  const summary = transitAlerts(schedules, assigned, tide);
  const data = { ...summary, updated_at: new Date().toISOString(),
    tide_available: tide.available, forecast_available: tide.forecast_available };
  alertCache = { at: Date.now(), data };
  res.set('Cache-Control', 'private, max-age=45')
    .json(req.query.detail === '1' ? detailedAlerts(data) : compactAlerts(data));
});

router.get('/', (req, res) => {
  const date = dateOrError(req);
  if (!validDate(date)) return res.status(400).json({ error: 'Data di servizio non valida.' });
  const schedule = getDepartures(date);
  if (!schedule.available) return res.status(400).json({ error: schedule.message });
  if (req.query.compact === '1') return res.set('Cache-Control', 'no-store, private')
    .json({ serviceDate: date, assignments: list.all(date) });
  const machines = [...new Set(schedule.trips.map(trip => trip.machineShift).filter(Boolean))].sort();
  const boats = db.prepare('SELECT id, nome, soglia_tronchetto FROM boats ORDER BY nome COLLATE NOCASE').all();
  res.set('Cache-Control', 'no-store, private').json({ serviceDate: date, machines, boats, assignments: list.all(date) });
});

router.put('/:machine', requireAdmin, (req, res) => {
  const date = dateOrError(req), machine = String(req.params.machine || '');
  const boatId = Number(req.body?.boat_id);
  if (!validDate(date) || !/^[A-Z0-9]{2,20}$/.test(machine) || !Number.isSafeInteger(boatId) || boatId < 1)
    return res.status(400).json({ error: 'Data, turno macchina o imbarcazione non validi.' });
  const schedule = getDepartures(date);
  if (!schedule.available || !schedule.trips.some(trip => trip.machineShift === machine))
    return res.status(400).json({ error: 'Turno macchina assente nel servizio scelto.' });
  if (!db.prepare('SELECT 1 FROM boats WHERE id = ?').get(boatId))
    return res.status(404).json({ error: 'Imbarcazione non trovata.' });
  db.prepare(`INSERT INTO machine_boats(service_date, machine_code, boat_id, updated_by)
    VALUES (?, ?, ?, ?) ON CONFLICT(service_date, machine_code) DO UPDATE SET
    boat_id = excluded.boat_id, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`)
    .run(date, machine, boatId, req.user.id);
  alertCache = null;
  res.json({ success: true });
});

router.delete('/:machine', requireAdmin, (req, res) => {
  const date = dateOrError(req), machine = String(req.params.machine || '');
  if (!validDate(date) || !/^[A-Z0-9]{2,20}$/.test(machine))
    return res.status(400).json({ error: 'Data o turno macchina non validi.' });
  const result = db.prepare('DELETE FROM machine_boats WHERE service_date = ? AND machine_code = ?').run(date, machine);
  if (!result.changes) return res.status(404).json({ error: 'Assegnazione non trovata.' });
  alertCache = null;
  res.json({ success: true });
});

export default router;
