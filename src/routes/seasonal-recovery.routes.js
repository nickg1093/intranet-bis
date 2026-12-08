import {Router,raw} from 'express';
import {recoveryStatus,runSeasonalRecovery,previewManualSeasonal,importManualSeasonal,cancelManualSeasonal} from '../services/seasonal-recovery.js';
import {requireAdmin} from '../middleware/auth.js';
import {requirePrivacy} from '../services/privacy.js';
import {MAX_IMPORT_BYTES} from '../services/seasonal-manual-stage.js';
export function createSeasonalRecoveryRouter(service={recoveryStatus,runSeasonalRecovery,previewManualSeasonal,importManualSeasonal,cancelManualSeasonal}){
 const router=Router();
 router.use(requireAdmin,requirePrivacy('administrative'),(_req,res,next)=>{res.set('Cache-Control','no-store, private');next();});
 let transfer=false;
 function gate(req,res,next){
  if(transfer||service.recoveryStatus().running)return res.status(409).json({error:'Una verifica è già in corso.'});
  if(!service.recoveryStatus().enabled)return res.status(503).json({error:'Recupero non disponibile.'});
  transfer=true;let released=false;const release=()=>{if(!released){released=true;transfer=false;}};
  res.once('finish',release);res.once('close',release);next();
 }
 const action=fn=>async(req,res,next)=>{try{res.json(await fn(req));}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}};
 const confirm=req=>{if(req.body?.confirmed!==true)throw Object.assign(Error('Conferma richiesta.'),{status:400});};
 router.get('/',(_req,res)=>res.json(service.recoveryStatus()));
 router.post('/',gate,action(req=>{confirm(req);return service.runSeasonalRecovery({origin:'admin',actor:req.user.id});}));
 router.post('/preview',gate,raw({type:'application/octet-stream',limit:MAX_IMPORT_BYTES,inflate:false}),action(req=>service.previewManualSeasonal(req.user.id,req.body)));
 router.post('/import',gate,action(req=>{confirm(req);return service.importManualSeasonal(req.user.id,req.body.id);}));
 router.post('/cancel',action(req=>{if(typeof req.body?.id==='string')service.cancelManualSeasonal(req.user.id,req.body.id);return {ok:true};}));
 router.use((err,req,res,next)=>{if(err.type==='entity.too.large')return res.status(413).json({error:'Il file supera 5 MB.'});if(err.type==='encoding.unsupported')return res.status(415).json({error:'Formato di caricamento non supportato.'});next(err);});
 return router;
}
