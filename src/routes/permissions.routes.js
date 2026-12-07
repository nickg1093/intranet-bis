import {Router} from 'express';
import db from '../config/database.js';
import {authorization} from '../services/authorization-runtime.js';
import {RULE_BY_ID} from '../services/authorization-catalog.js';
const router=Router();
router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
const safe=fn=>(req,res,next)=>{try{res.json(fn(req));}catch(e){if(e.status)return res.status(e.status).json({error:e.message,code:e.code});next(e);}};
router.get('/',safe(req=>authorization.panel(req.user.id,{targetType:req.query.targetType,targetKey:Number(req.query.targetKey)})));
router.post('/preview',safe(req=>authorization.impact(req.user.id,req.body)));
router.post('/',safe(req=>authorization.apply(req.user.id,req.body)));
router.get('/history',safe(req=>{
 const page=authorization.history(req.user.id,{targetKey:Number(req.query.targetKey),before:req.query.before==null?null:Number(req.query.before)});
 const name=db.prepare("SELECT nome||' '||cognome||' · '||matricola AS label FROM users WHERE id=?");
 return {...page,items:page.items.map(e=>({...e,actor_label:name.get(e.actor_id)?.label||'Account '+e.actor_id,action_label:RULE_BY_ID.get(e.capability)?.label||e.capability,restorable:false}))};
}));
export default router;
