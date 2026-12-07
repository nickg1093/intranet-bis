import {Router} from 'express';
import db from '../config/database.js';
import {authorization} from '../services/authorization-runtime.js';
import {BY_ID,managementReady} from '../services/authorization-catalog.js';

const router=Router();
router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
const safe=fn=>(req,res,next)=>{try{res.json(fn(req));}catch(e){if(e.status)return res.status(e.status).json({error:e.message,code:e.code||'AUTHORIZATION_POLICY'});next(e);}};
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
// Solo adattatori con gestione end-to-end verificabile sono modificabili.
// Il pannello e le API sono generici; l'abilitazione delle altre famiglie richiede i rispettivi test.
const assertReady=body=>{
 const cap=BY_ID.get(body?.capability);
 if(!managementReady(cap)||(body.scope??'*')!=='*')fail(400,'Gestione di questa azione non ancora disponibile.');
};
router.get('/',safe(req=>authorization.panel(req.user.id,{
 targetType:req.query.targetType,targetKey:req.query.targetType==='exception'?Number(req.query.targetKey):req.query.targetKey
})));
router.post('/preview',safe(req=>{assertReady(req.body);return authorization.impact(req.user.id,req.body);}));
router.post('/',safe(req=>{assertReady(req.body);return authorization.apply(req.user.id,req.body);}));
router.get('/history',safe(req=>{
 const page=authorization.history(req.user.id,{before:req.query.before==null?null:Number(req.query.before)});
 const name=db.prepare("SELECT nome||' '||cognome||' · '||matricola AS label FROM users WHERE id=?");
 // L'evento è già filtrato dal mandato. I nomi servono per la tracciabilità.
 return {...page,items:page.items.map(e=>({...e,actor_label:name.get(e.actor_id)?.label||'Account '+e.actor_id,
  target_label:e.target_type==='exception'||e.target_type.startsWith('mandate:')?name.get(Number(e.target_key))?.label||'Account '+e.target_key:e.target_key,
  restorable:['exception','default'].includes(e.target_type),
  action_label:BY_ID.get(e.capability)?.label||e.capability}))};
}));
router.post('/restore',safe(req=>{
 const id=Number(req.body.eventId),event=db.prepare('SELECT * FROM authorization_events WHERE id=?').get(id);
 if(!event)fail(404,'Evento non disponibile.');
 if(!['exception','default'].includes(event.target_type))fail(409,'Il mandato revocato dal ciclo di vita richiede una nuova attribuzione esplicita.');
 assertReady({capability:event.capability,scope:event.scope});
 const mandate=db.prepare("SELECT 1 FROM authorization_mandates WHERE actor_id=? AND operation='audit' AND capability=? AND scope IN (?, '*')").get(req.user.id,event.capability,event.scope);
 if(!mandate)fail(403,'Evento non disponibile.');
 return authorization.restore(req.user.id,id,req.body.revision,req.body.reason);
}));
export default router;
