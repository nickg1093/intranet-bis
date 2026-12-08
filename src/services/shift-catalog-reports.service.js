import db from '../config/database.js';
import {authorization} from './authorization-runtime.js';
import {shiftCatalog,setCatalogAdditions,periodStart,periodEnd} from './shift-catalog.service.js';
import {normalizeCatalogReport,catalogConflict,catalogCsv} from './shift-catalog-report-validation.js';
import {todayRome} from './shift-matching.service.js';
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
const approved=()=>db.prepare("SELECT payload_json FROM shift_catalog_reports WHERE status='approved' ORDER BY id").all().map(x=>normalizeCatalogReport(JSON.parse(x.payload_json),{approval:true}));
export function refreshCatalogReports(){return setCatalogAdditions(approved());}
refreshCatalogReports();
export function submitCatalogReport(user,input){
 if(!authorization.decide(user.id,'catalog.report').effective)fail('Segnalazione turno non autorizzata.',403);
 const row=normalizeCatalogReport(input);
 // A report is an explicit contribution, not access to a user's calendar.
 if(row.valido_dal&&row.valido_al&&catalogConflict(row,shiftCatalog))fail('Esiste già un turno con validità sovrapposta. Non viene sovrascritto.');
 const json=JSON.stringify(row);
 return db.transaction(()=>{
  const prior=db.prepare("SELECT id FROM shift_catalog_reports WHERE user_id=? AND payload_json=? AND status='pending'").get(user.id,json);
  if(prior)return {id:prior.id,status:'pending'};
  if(db.prepare("SELECT count(*) n FROM shift_catalog_reports WHERE user_id=? AND status='pending'").get(user.id).n>=20)fail('Hai già 20 segnalazioni da verificare.');
  const result=db.prepare('INSERT INTO shift_catalog_reports(user_id,payload_json) VALUES(?,?)').run(user.id,json);
  return {id:Number(result.lastInsertRowid),status:'pending'};
 })();
}
export function listCatalogReports(){
 return db.prepare("SELECT id,payload_json,status,created_at,reviewed_at FROM shift_catalog_reports ORDER BY status='pending' DESC,id ASC LIMIT 200").all().map(({payload_json,...x})=>({...x,turn:JSON.parse(payload_json)}));
}
export function reviewCatalogReport(id,input){
 if(!Number.isSafeInteger(id)||id<1||!input||typeof input!=='object')fail('Richiesta non valida.',400);
 const result=db.transaction(()=>{
  const report=db.prepare('SELECT * FROM shift_catalog_reports WHERE id=?').get(id);
  if(!report||report.status!=='pending')fail('Segnalazione già gestita o non disponibile.');
  if(input.action==='reject'){db.prepare("UPDATE shift_catalog_reports SET status='rejected',reviewed_at=CURRENT_TIMESTAMP WHERE id=?").run(id);return {status:'rejected'};}
  if(input.action!=='approve')fail('Azione non valida.',400);
  const row=normalizeCatalogReport(input.turn,{approval:true});
  if(catalogConflict(row,shiftCatalog))fail('Codice già presente nel periodo: modifica le date. Il CSV originale non viene sovrascritto.');
  // A new definition must not change the identity of a linked outside-catalog agreement.
  const open=db.prepare(`SELECT 1 FROM personal_shifts s JOIN shift_swap_requests r ON r.owner_id=s.user_id
    WHERE upper(trim(s.code))=? AND s.shift_date BETWEEN ? AND ? AND s.shift_date>?
    AND r.status='open' AND json_extract(r.offer_json,'$.outside_catalog')=1 AND json_extract(r.offer_json,'$.from')=s.shift_date
    AND json_array_length(r.source_json)>0 LIMIT 1`).get(row.codice,periodStart(row),periodEnd(row),todayRome());
  if(open)fail('Esiste una richiesta futura ancora aperta per questo turno. Concludila o ritirala prima di approvare.');
  const active=db.prepare(`SELECT 1 FROM personal_shifts s JOIN shift_swap_proposals p
    JOIN shift_swap_requests r ON r.id=p.request_id
    WHERE upper(trim(s.code))=? AND s.shift_date BETWEEN ? AND ? AND s.shift_date>?
    AND p.status IN ('pending','agreed','approved') AND (
      (s.user_id=r.owner_id AND json_extract(r.offer_json,'$.outside_catalog')=1 AND json_extract(r.offer_json,'$.from')=s.shift_date AND p.owner_applied=0)
      OR (s.user_id=p.proposer_id AND json_extract(p.offer_json,'$.outside_catalog')=1 AND json_extract(p.offer_json,'$.from')=s.shift_date AND p.proposer_applied=0)
    ) LIMIT 1`).get(row.codice,periodStart(row),periodEnd(row),todayRome());
  if(active)fail('Una proposta o un accordo futuro collegato a questo codice è ancora attivo. Attendi la conclusione prima di approvare.');
  // Remove the contributor link on publication: only general shift data survive.
  db.prepare("UPDATE shift_catalog_reports SET payload_json=?,status='approved',user_id=NULL,reviewed_at=CURRENT_TIMESTAMP WHERE id=?").run(JSON.stringify(row),id);
  return {status:'approved'};
 })();
 if(result.status==='approved')refreshCatalogReports();
 return result;
}
export function approvedCatalogCsv(){return catalogCsv(approved().filter(row=>shiftCatalog.some(t=>JSON.stringify(t)===JSON.stringify(row))));}
