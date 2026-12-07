import { Router } from 'express';
import db from '../config/database.js';
import {requireCapability,authorization} from '../services/authorization-runtime.js';
import {assignmentPermissions,canAssignment,canEditPlan,authorizePlan,requireAnyAssignment,assignmentDenied} from '../services/assignment-authorization.js';
import {dataRevision} from '../services/gtfs-archive.js';
import { getDepartures } from '../services/gtfs.service.js';
import { addDays, validDate } from '../services/shift-math.js';
import { getTideData } from '../services/tide.service.js';
import { transitAlerts } from '../services/schedule-transit.service.js';
import { machinePlans, publicPlan, projectTripAssignments, passageBoat, previewMachineOperation, commitMachineOperation, confirmOperationalMachine } from '../services/machine-boat-plans.js';
import { createHash } from 'node:crypto';

const router = Router();
const list = db.prepare(`SELECT mb.service_date, mb.machine_code, mb.boat_id, mb.updated_at,
  b.nome, b.soglia_tronchetto, u.nome AS editor_nome, u.cognome AS editor_cognome
  FROM machine_boats mb JOIN boats b ON b.id = mb.boat_id
  JOIN users u ON u.id = mb.updated_by WHERE mb.service_date = ? ORDER BY mb.machine_code`);
let alertCache = null,assignmentGeneration=0;
function invalidateAlerts(){alertCache=null;assignmentGeneration++;}
const dateOrError = req => String(req.query.date || req.body?.service_date || '');
// La mappa e l'elenco ricevono solo gli identificativi delle corse critiche.
// I trasferimenti a vuoto non hanno un elemento da selezionare sulla mappa.
const tripAlerts = data => data.items.filter(item => item.kind === 'corsa').map(item => ({
  serviceDate: item.serviceDate, tripId: item.tripId, feedId:item.feedId,dataRevision:item.dataRevision,location: item.location,
  status: item.status, threshold: item.threshold, action: item.action, continuity: item.continuity,
  direction: item.direction
}));
const compactAlerts = data => ({ ...data, items: data.items.slice(0, 1), tripAlerts: tripAlerts(data) });
const detailedAlerts = data => ({ ...data, items: data.items.slice(0, 8), tripAlerts: tripAlerts(data) });

router.get('/alerts', requireCapability('assignments.read'), async (req, res) => {
  if (alertCache && alertCache.revision===dataRevision() && Date.now() - alertCache.at < 55_000) {
    return res.json(req.query.detail === '1' ? detailedAlerts(alertCache.data) : compactAlerts(alertCache.data));
  }
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const dates = [addDays(date, -1), date, addDays(date, 1)];
  let schedules = dates.map(getDepartures).filter(schedule => schedule.available);
  const revision=dataRevision();
  const generation=assignmentGeneration;
  let plans = new Map(schedules.map(schedule=>[schedule.serviceDate,machinePlans(schedule.serviceDate,schedule)]));
  const assigned = window=>plans.has(window.serviceDate)?passageBoat(plans.get(window.serviceDate),window):null;
  const tide = await getTideData();
  if(revision!==dataRevision())schedules=dates.map(getDepartures).filter(s=>s.available);
  if(generation!==assignmentGeneration||revision!==dataRevision())plans=new Map(schedules.map(schedule=>[schedule.serviceDate,machinePlans(schedule.serviceDate,schedule)]));
  if(!canAssignment(req.user.id,'read'))return res.status(403).json(assignmentDenied());
  const summary = transitAlerts(schedules, assigned, tide);
  const data = { ...summary, updated_at: new Date().toISOString(),
    tide_updated_at:tide.updated_at,forecast_updated_at:tide.forecast_updated_at,
    tide_available: tide.available, forecast_available: tide.forecast_available };
  alertCache = { at: Date.now(), revision:dataRevision(),data };
  res.set('Cache-Control', 'private, no-store')
    .json(req.query.detail === '1' ? detailedAlerts(data) : compactAlerts(data));
});

router.get('/', requireCapability('assignments.read'), (req, res) => {
  const date = dateOrError(req);
  if (!validDate(date)) return res.status(400).json({ error: 'Data di servizio non valida.' });
  const schedule = getDepartures(date);
  const state=machinePlans(date,schedule),tripAssignments=projectTripAssignments(state);
  if (req.query.compact === '1') return res.set('Cache-Control', 'no-store, private')
    .json({ serviceDate: date,feedId:schedule.feedId,dataRevision:schedule.dataRevision,assignments: list.all(date), tripAssignments });
  const machines = [...state.plans.keys()];
  const boats = db.prepare('SELECT id, nome, soglia_tronchetto FROM boats ORDER BY nome COLLATE NOCASE').all();
  res.set('Cache-Control', 'no-store, private').json({ serviceDate: date,feedId:schedule.feedId,dataRevision:schedule.dataRevision,operationalStatus:schedule.operationalStatus,machines, boats, assignments: list.all(date), tripAssignments, plans:[...state.plans.values()].map(p=>publicPlan(p)),feedAvailable:schedule.available,feedMessage:schedule.message,availableCodes:canAssignment(req.user.id,'confirm')?state.availableCodes:[],permissions:assignmentPermissions(req.user.id),authorization_revision:authorization.revision() });
});

router.post('/confirm-operational',requireCapability('assignments.confirm'),(req,res)=>{
 const date=dateOrError(req),machine=String(req.body?.machine_code||'');
 if(!validDate(date)||!/^[A-Z0-9]{2,20}$/.test(machine))return res.status(400).json({error:'Data o turno non validi.'});
 const result=confirmOperationalMachine(date,machine,req.user.id);
 if(result.error)return res.status(result.status).json(result);
 invalidateAlerts();res.json(result);
});

// Anteprima e copia del giorno precedente, solo per amministratori.
// La copia riguarda esclusivamente codici turno presenti nel servizio
// selezionato e ancora senza barca. Mai sovrascrivere assegnazioni esistenti.
const targetCodes = db.prepare('SELECT machine_code FROM machine_boats WHERE service_date = ? UNION SELECT machine_code FROM machine_boat_changes WHERE service_date = ?');
const copyInsert = db.prepare(`INSERT OR IGNORE INTO machine_boats
  (service_date, machine_code, boat_id, updated_by) VALUES (?, ?, ?, ?)`);

function previousDayPreview(date) {
  const schedule = getDepartures(date);
  if (!schedule.available) return { error: schedule.message, status: 400 };
  const previousDate = addDays(date, -1);
  const validMachines = new Set([...machinePlans(date,schedule).plans.values()].filter(p=>!p.ctx.ambiguous).map(p=>p.machine));
  const assigned = new Set(targetCodes.all(date,date).map(row => row.machine_code));
  const previousState=machinePlans(previousDate);
  const previous = [...previousState.plans.values()].filter(p=>!p.ctx.ambiguous&&p.bands[0]?.verified&&p.bands[0].boat_id).map(p=>({machine_code:p.machine,boat_id:p.bands[0].boat_id,nome:p.bands[0].nome}));
  const lateOnlyCount=previousState.changes.filter((row,i,all)=>!previous.some(p=>p.machine_code===row.machine_code)&&all.findIndex(r=>r.machine_code===row.machine_code)===i).length;
  const matching = previous.filter(row => validMachines.has(row.machine_code));
  const eligible = matching.filter(row => !assigned.has(row.machine_code));
  const revision=createHash('sha256').update(JSON.stringify([date,previousDate,previous,Array.from(assigned).sort(),[...validMachines].sort(),lateOnlyCount])).digest('hex');
  return { date, previousDate, revision, lateOnlyCount, previousCount: previous.length+lateOnlyCount,
    matchingCount: matching.length, preservedCount: matching.length - eligible.length,
    unmatchedCount: previous.length - matching.length, eligible, status: 200 };
}

router.get('/changes', requireCapability('assignments.history'), (req,res)=>{
  const date=dateOrError(req);
  if(!validDate(date))return res.status(400).json({error:'Data non valida.'});
  const before=req.query.before==null?null:Number(req.query.before),query=String(req.query.q||'').trim();
  if(before!==null&&(!Number.isSafeInteger(before)||before<1)||query.length>100)return res.status(400).json({error:'Filtri storico non validi.'});
  const items=db.prepare(`SELECT e.id,e.machine_code,e.service_date,e.created_at,e.source,
    before.nome old_boat,after.nome new_boat,band.operation,band.from_second,band.through_second,
    u.nome editor_name,u.cognome editor_surname
    FROM machine_assignment_events e
    LEFT JOIN machine_assignment_band_events band ON band.event_id=e.id
    LEFT JOIN boats before ON before.id=e.old_boat_id
    LEFT JOIN boats after ON after.id=e.new_boat_id
    JOIN users u ON u.id=e.changed_by
    WHERE e.service_date=? AND (? IS NULL OR e.id<?)
      AND (?='' OR instr(lower(e.machine_code||' '||COALESCE(before.nome,'')||' '||COALESCE(after.nome,'')||' '||u.nome||' '||u.cognome),lower(?))>0)
    ORDER BY e.id DESC LIMIT 101`).all(date,before,before,query,query);
  res.set('Cache-Control','no-store,private').json({items:items.slice(0,100),nextBefore:items.length>100?items[99].id:null});
});

router.get('/copy-previous', requireCapability('assignments.copy'), (req, res) => {
  const date = dateOrError(req);
  if (!validDate(date)) return res.status(400).json({ error: 'Data di servizio non valida.' });
  const preview = previousDayPreview(date);
  if (preview.error) return res.status(preview.status).json({ error: preview.error });
  res.set('Cache-Control', 'no-store, private').json({
    serviceDate: preview.date, previousDate: preview.previousDate,
    previousCount: preview.previousCount, eligibleCount: preview.eligible.length, revision:preview.revision, lateOnlyCount:preview.lateOnlyCount,
    preservedCount: preview.preservedCount, unmatchedCount: preview.unmatchedCount,
    items: preview.eligible.map(({ machine_code, nome }) => ({ machine_code, nome }))
  });
});

router.post('/copy-previous', requireCapability('assignments.copy'), (req, res) => {
  const date = dateOrError(req);
  if (!validDate(date)) return res.status(400).json({ error: 'Data di servizio non valida.' });
  // Tutte le letture e le scritture vengono eseguite nella stessa transazione.
  // Se un altro amministratore ha già compilato una macchina, IGNORE la preserva.
  const copy = db.transaction(() => {
    const preview = previousDayPreview(date);
    if (preview.error) return { error: preview.error, status: preview.status };
    if(req.body?.revision!==preview.revision)return {error:'Assegnazioni cambiate. Ripeti l’anteprima.',status:409};
    let copied = 0;
    for (const row of preview.eligible) {
      const changed=copyInsert.run(date, row.machine_code, row.boat_id, req.user.id).changes;
      copied += changed;
      if(changed)db.prepare("INSERT INTO machine_assignment_events (service_date,machine_code,old_boat_id,new_boat_id,changed_by,source) VALUES (?,?,NULL,?,?,'copy')")
        .run(date,row.machine_code,row.boat_id,req.user.id);
    }
    return { success: true, serviceDate: date, previousDate: preview.previousDate,
      copied, preservedCount: preview.preservedCount,
      unmatchedCount: preview.unmatchedCount, previousCount: preview.previousCount };
  })();
  if (copy.error) return res.status(copy.status).json({ error: copy.error });
  if (copy.copied){
    invalidateAlerts();
  }
  res.set('Cache-Control', 'no-store, private').json(copy);
});


router.get('/:machine/plan',requireCapability('assignments.read'),(req,res)=>{
 const date=dateOrError(req),machine=String(req.params.machine||'');
 if(!validDate(date)||!/^[A-Z0-9]{2,20}$/.test(machine))return res.status(400).json({error:'Data o turno non validi.'});
 const p=machinePlans(date).plans.get(machine);
 if(!p)return res.status(404).json({error:'Turno macchina non disponibile.'});
 res.set('Cache-Control','private,no-store').json({...publicPlan(p,canEditPlan(req.user.id)),permissions:assignmentPermissions(req.user.id)});
});
router.post('/:machine/preview',requireAnyAssignment('assign','change','correct','remove'),(req,res)=>{
 const date=dateOrError(req),machine=String(req.params.machine||'');
 if(!validDate(date)||!/^[A-Z0-9]{2,20}$/.test(machine))return res.status(400).json({error:'Data o turno non validi.'});
 const plan=machinePlans(date).plans.get(machine),result=previewMachineOperation(plan,req.body||{});
 if(result.error)return res.status(result.status).json(result);
 if(!authorizePlan(req.user.id,plan,result))return res.status(403).json(assignmentDenied());
 res.set('Cache-Control','private,no-store').json({from:result.from,to:result.to,before:result.before,after:result.after,revision:result.revision});
});
router.put('/:machine/plan',requireAnyAssignment('assign','change','correct','remove'),(req,res)=>{
 const date=dateOrError(req),machine=String(req.params.machine||'');
 if(!validDate(date)||!/^[A-Z0-9]{2,20}$/.test(machine))return res.status(400).json({error:'Data o turno non validi.'});
 const result=commitMachineOperation(date,machine,req.body||{},req.user.id,(plan,preview)=>authorizePlan(req.user.id,plan,preview));
 if(result.error)return res.status(result.status).json(result);
 invalidateAlerts();res.json(result);
});

router.put('/:machine', requireAnyAssignment('assign','correct'), (req, res) => {
  const date = dateOrError(req), machine = String(req.params.machine || '');
  const boatId = Number(req.body?.boat_id);
  if (!validDate(date) || !/^[A-Z0-9]{2,20}$/.test(machine) || !Number.isSafeInteger(boatId) || boatId < 1)
    return res.status(400).json({ error: 'Data, turno macchina o imbarcazione non validi.' });
  const schedule = getDepartures(date);
  if (!schedule.available || !schedule.trips.some(trip => trip.machineShift === machine))
    return res.status(400).json({ error: 'Turno macchina assente nel servizio scelto.' });
  if (!db.prepare('SELECT 1 FROM boats WHERE id = ?').get(boatId))
    return res.status(404).json({ error: 'Imbarcazione non trovata.' });
  if(db.prepare('SELECT 1 FROM machine_boat_changes WHERE service_date=? AND machine_code=?').get(date,machine))return res.status(409).json({error:'Aggiorna l’app: il turno contiene fasce di assegnazione.'});
  if(req.body?.revision!==machinePlans(date,schedule).plans.get(machine)?.revision)return res.status(409).json({error:'Assegnazioni cambiate. Aggiorna l’app e ricarica prima di modificare.'});
  const oldAssignment=db.prepare('SELECT boat_id FROM machine_boats WHERE service_date=? AND machine_code=?').get(date,machine);
  if(!canAssignment(req.user.id,oldAssignment?'correct':'assign'))return res.status(403).json(assignmentDenied());
  if(oldAssignment?.boat_id===boatId)return res.json({success:true,unchanged:true});
  const eventId=db.transaction(()=>{
    db.prepare(`INSERT INTO machine_boats(service_date, machine_code, boat_id, updated_by)
      VALUES (?, ?, ?, ?) ON CONFLICT(service_date, machine_code) DO UPDATE SET
      boat_id = excluded.boat_id, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`)
      .run(date, machine, boatId, req.user.id);
    return db.prepare("INSERT INTO machine_assignment_events (service_date,machine_code,old_boat_id,new_boat_id,changed_by,source) VALUES (?,?,?,?,?,'manual')")
      .run(date,machine,oldAssignment?.boat_id??null,boatId,req.user.id).lastInsertRowid;
  })();
  invalidateAlerts();
  res.json({ success: true });
});

router.delete('/:machine', requireCapability('assignments.remove'), (req, res) => {
  const date = dateOrError(req), machine = String(req.params.machine || '');
  if (!validDate(date) || !/^[A-Z0-9]{2,20}$/.test(machine))
    return res.status(400).json({ error: 'Data o turno macchina non validi.' });
  if(db.prepare('SELECT 1 FROM machine_boat_changes WHERE service_date=? AND machine_code=?').get(date,machine))return res.status(409).json({error:'Aggiorna l’app: il turno contiene fasce di assegnazione.'});
  const plan=machinePlans(date).plans.get(machine);
  if(!plan||req.query.revision!==plan.revision)return res.status(409).json({error:'Assegnazioni cambiate. Aggiorna l’app e ricarica prima di modificare.'});
  const old=db.prepare('SELECT boat_id FROM machine_boats WHERE service_date=? AND machine_code=?').get(date,machine);
  if(!old)return res.status(404).json({error:'Assegnazione non trovata.'});
  const id=db.transaction(()=>{
    db.prepare('DELETE FROM machine_boats WHERE service_date = ? AND machine_code = ?').run(date,machine);
    return db.prepare("INSERT INTO machine_assignment_events (service_date,machine_code,old_boat_id,new_boat_id,changed_by,source) VALUES (?,?,?,NULL,?,'manual')")
      .run(date,machine,old.boat_id,req.user.id).lastInsertRowid;
  })();
  invalidateAlerts();
  res.json({success:true});
});

export default router;
