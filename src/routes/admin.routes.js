import {recoveryStatus,runSeasonalRecovery,previewManualSeasonal,importManualSeasonal,cancelManualSeasonal} from '../services/seasonal-recovery.js';
import permissionRoutes from './permissions.routes.js';
import {listCatalogReports,reviewCatalogReport,approvedCatalogCsv} from '../services/shift-catalog-reports.service.js';
import { purgeSwaps,recordSwapConsent,swapConsent,swapPolicy,swapPolicyHash } from '../services/shift-swaps-privacy.service.js';
import {inspectAssistedOtp,issueAssistedOtp,assistedOtpHistory} from '../services/assisted-otp.js';
import {listRegistrations,reviseRegistration,recordDelivery,deleteRegistration} from '../services/registration-attempts.js';
import {sendOTP} from '../services/service.js';
import {persistPendingWrites} from '../config/database.js';
import { Router,raw } from 'express';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import db, { downloadEncryptedBackup } from '../config/database.js';
import { requireAdmin } from '../middleware/auth.js';
import { usageSnapshot } from '../services/usage.js';
import { requirePrivacy } from '../services/privacy.js';
import {recordAccountAuthorizationChange} from '../services/authorization-policy.js';

const router = Router();
router.use(requireAdmin);
router.use(requirePrivacy('administrative'));
router.use('/permissions',permissionRoutes);
router.get('/privacy-erasures', (req,res) => {
  res.set('Cache-Control','no-store').json(db.prepare('SELECT id,user_id,purpose,state,created_at,updated_at FROM privacy_erasure_jobs ORDER BY id DESC LIMIT 100').all());
});
router.get('/catalog/reports',(_req,res)=>res.set('Cache-Control','no-store, private').json(listCatalogReports()));
router.post('/catalog/reports/:id',(req,res,next)=>{try{res.json(reviewCatalogReport(Number(req.params.id),req.body));}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}});
router.get('/catalog/approved.csv',(_req,res)=>res.set('Cache-Control','no-store, private').type('text/csv').attachment('shift-catalog-contributi.csv').send(approvedCatalogCsv()));
router.get('/seasonal-recovery',(_req,res)=>res.set('Cache-Control','no-store, private').json(recoveryStatus()));
router.post('/seasonal-recovery',async(req,res,next)=>{try{if(!recoveryStatus().enabled)return res.status(503).json({error:'Recupero non disponibile.'});if(req.body.confirmed!==true)return res.status(400).json({error:'Conferma richiesta.'});const result=await runSeasonalRecovery({origin:'admin',actor:req.user.id});res.set('Cache-Control','no-store, private').json(result);}catch(e){next(e);}});
let seasonalTransfer=false;
function seasonalTransferGate(req,res,next){
 if(seasonalTransfer)return res.status(409).json({error:'Una verifica è già in corso.'});
 seasonalTransfer=true;const release=()=>{seasonalTransfer=false;};res.once('finish',release);res.once('close',release);next();
}
const seasonalAction=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store, private').json(await fn(req));}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}};
router.post('/seasonal-recovery/preview',seasonalTransferGate,raw({type:'application/octet-stream',limit:5*1024*1024,inflate:false}),seasonalAction(req=>previewManualSeasonal(req.user.id,req.body)));
router.post('/seasonal-recovery/import',seasonalAction(req=>{if(req.body.confirmed!==true)throw Object.assign(Error('Conferma richiesta.'),{status:400});return importManualSeasonal(req.user.id,req.body.id);}));
router.post('/seasonal-recovery/cancel',seasonalAction(req=>{if(typeof req.body.id==='string')cancelManualSeasonal(req.user.id,req.body.id);return {ok:true};}));
router.use((err,req,res,next)=>{if(req.path.startsWith('/seasonal-recovery')&&err.type==='entity.too.large')return res.status(413).json({error:'Il file supera 5 MB.'});next(err);});
router.get('/usage', (req, res) => res.set('Cache-Control', 'no-store, private').json(usageSnapshot()));

router.get('/backup', async (req, res) => {
  try {
    const archive = await downloadEncryptedBackup();
    res.set('Cache-Control', 'no-store, private');
    res.set('Content-Type', 'application/octet-stream');
    res.set('Content-Disposition', `attachment; filename="intranet-bis-${new Date().toISOString().slice(0, 10)}.enc"`);
    res.send(archive);
  } catch (error) {
    res.status(503).json({ error: `Backup non disponibile: ${error.message}` });
  }
});

router.get('/assisted-otp/history',(_req,res)=>res.set('Cache-Control','no-store, private').json(assistedOtpHistory(db)));
router.post('/assisted-otp/inspect',(req,res,next)=>{
  try{res.json(inspectAssistedOtp(db,req.body.reference));}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}
});
router.post('/assisted-otp/issue',(req,res,next)=>{
  try{res.json(issueAssistedOtp(db,req.user.id,req.body.reference,req.body.confirmed));}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}
});

router.get('/registration-attempts',(_req,res)=>res.set('Cache-Control','no-store, private').json(listRegistrations(db)));
router.post('/registration-attempts/:id/resend',async(req,res,next)=>{
 try{
  const result=reviseRegistration(db,Number(req.params.id),req.body);
  await persistPendingWrites();
  const delivered=await sendOTP(result.email,result.code,'REGISTER');
  recordDelivery(db,result.otpId,result.code,delivered);
  res.json({delivered,email:result.email,expires_at:result.expires_at});
 }catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}
});
router.post('/registration-attempts/:id/assist',(req,res,next)=>{
 try{res.json(issueAssistedOtp(db,req.user.id,req.body.reference,req.body.confirmed,Date.now(),Number(req.params.id)));}
 catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}
});
router.delete('/registration-attempts/:id',(req,res,next)=>{
 try{deleteRegistration(db,Number(req.params.id));res.json({success:true});}
 catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}
});
router.get('/users', (req, res) => {
  res.set('Cache-Control', 'no-store, private').json(db.prepare('SELECT id, matricola, nome, cognome, email, role, professional_role, group_name, active, verified, approved_at, created_at FROM users ORDER BY CASE WHEN active = 1 AND verified = 1 AND approved_at IS NULL THEN 0 ELSE 1 END, cognome, nome').all());
});

router.post('/users/:id/approve', (req, res) => {
  const id = Number(req.params.id);
  const professionalRole = req.body.professional_role;
  const role = req.body.role ?? 'member', group = req.body.group_name;
  if (!Number.isSafeInteger(id) || id < 1 || !['sailor', 'captain', 'inspector'].includes(professionalRole) ||
      !['member', 'admin'].includes(role) || (group != null && (typeof group !== 'string' || group.trim().length < 2 || group.trim().length > 50)))
    return res.status(400).json({ error: 'Seleziona qualifica, accesso e gruppo validi.' });
  // Anche gruppo e livello di accesso scelti nella riga devono essere salvati:
  // l'approvazione non deve ignorare silenziosamente due campi del modulo.
  const result = db.transaction(()=>{
    const saved=db.prepare("UPDATE users SET professional_role = ?, role = ?, group_name = COALESCE(?, group_name), approved_at = CURRENT_TIMESTAMP, approved_by = ? WHERE id = ? AND active = 1 AND verified = 1 AND approved_at IS NULL")
      .run(professionalRole, role, group?.trim() ?? null, req.user.id, id);
    if(saved.changes)recordAccountAuthorizationChange(db,req.user.id,id,'Approvazione account');
    return saved;
  })();
  if (!result.changes) return res.status(409).json({ error: 'Account non in attesa di approvazione.' });
  res.json({ success: true, message: 'Accesso approvato.' });
});

router.patch('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT id, role, professional_role, approved_at FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Account non trovato.' });
  if (!user.approved_at) return res.status(409).json({ error: 'Approva prima la registrazione e assegna la qualifica.' });
  const role = req.body.role ?? user.role;
  const professionalRole = req.body.professional_role ?? user.professional_role;
  const group = req.body.group_name;
  if (!['admin', 'member'].includes(role) || !['captain', 'sailor', 'inspector'].includes(professionalRole) || (group != null && (typeof group !== 'string' || group.trim().length < 2 || group.trim().length > 50))) {
    return res.status(400).json({ error: 'Ruolo o gruppo non valido.' });
  }
  if (id === req.user.id && role !== 'admin') return res.status(400).json({ error: 'Non puoi revocare il tuo ruolo amministratore.' });
  try{db.transaction(()=>{
    db.prepare('UPDATE users SET role = ?, professional_role = ?, group_name = COALESCE(?, group_name) WHERE id = ?').run(role, professionalRole, group?.trim() ?? null, id);
    if(role!==user.role||professionalRole!==user.professional_role)recordAccountAuthorizationChange(db,req.user.id,id,'Variazione profilo account');
  })();}catch(e){if(e.status)return res.status(e.status).json({error:e.message,code:e.code});throw e;}
  res.json({ success: true });
});

router.post('/users/:id/reset', (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Non puoi disattivare il tuo account.' });
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Account non trovato.' });
  // Le segnalazioni restano attribuite al medesimo ID per conservare la traccia.
  try{db.transaction(()=>{
    recordAccountAuthorizationChange(db,req.user.id,id,'Disattivazione account',{clearExceptions:true});
    db.prepare('DELETE FROM notification_admin_reads WHERE user_id=? OR item_key LIKE ?').run(id,'registration:'+id+':%');
    if(swapConsent(id).previous!=='unset')recordSwapConsent(id,'revoke',swapPolicy.version,swapPolicyHash);
    db.prepare("UPDATE users SET active = 0, verified = 0, approved_at = NULL, approved_by = NULL, role = 'member', password_hash = ?, session_version = session_version + 1 WHERE id = ?")
      .run(bcrypt.hashSync(randomBytes(32).toString('hex'), 12), id);
  })();}catch(e){if(e.status)return res.status(e.status).json({error:e.message,code:e.code});throw e;}
  res.json({ success: true, message: 'Account disattivato. Può registrarsi di nuovo con la stessa matricola ed email.' });
});

router.delete('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Non puoi eliminare il tuo account.' });
  const user = db.prepare('SELECT id, email FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Account non trovato.' });
  const history = db.prepare('SELECT (SELECT COUNT(*) FROM reports WHERE user_id = ?) + (SELECT COUNT(*) FROM report_updates WHERE user_id = ?) + (SELECT COUNT(*) FROM machine_boats WHERE updated_by = ?) + (SELECT COUNT(*) FROM boat_chat_messages WHERE user_id = ?) + (SELECT COUNT(*) FROM machine_assignment_events WHERE changed_by = ?) + (SELECT COUNT(*) FROM machine_operational_days WHERE confirmed_by = ?) AS n').get(id, id, id, id, id, id).n;
  if (history) return res.status(409).json({ error: 'L’account ha una cronologia di segnalazioni o assegnazioni. Usa il reset per conservare la tracciabilità.' });
  try{db.transaction(() => {
    recordAccountAuthorizationChange(db,req.user.id,id,'Eliminazione account',{clearExceptions:true});
    db.prepare('DELETE FROM otps WHERE email = ?').run(user.email);
    db.prepare('DELETE FROM user_notifications WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM boat_favorites WHERE user_id = ?').run(id);
    purgeSwaps(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  })();}catch(e){if(e.status)return res.status(e.status).json({error:e.message,code:e.code});throw e;}
  res.json({ success: true });
});

export default router;
