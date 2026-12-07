import {Router} from 'express';
import {crewAccess,crewForRequest} from '../services/crew-calendar.service.js';
const router=Router();
router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store, max-age=0');next();});
router.get('/access',(req,res)=>res.json({enabled:crewAccess(req.user)}));
router.get('/',(req,res)=>{
 if(!crewAccess(req.user))return res.status(403).json({error:'Consultazione equipaggio non abilitata.'});
 const {date,code,trip,at,feedId,revision}=req.query;
 if([date,code,trip].some(v=>typeof v!=='string')||at!==undefined&&typeof at!=='string')return res.status(400).json({error:'Contesto operativo non valido.'});
 const result=crewForRequest({date,code,tripId:trip,at:at??null,feedId,revision});
 return result.status===200?res.json(result.data):res.status(result.status).json({...(result.reason?{code:result.reason}:{}),error:result.reason==='CREW_DATE_SCOPE'?'Consultazione nominativa limitata alla giornata di servizio corrente.':result.status===400?'Contesto operativo non valido.':'Associazione operativa non disponibile per questo servizio.'});
});
export default router;
