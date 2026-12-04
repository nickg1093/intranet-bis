import { Router } from 'express';
import { swapPolicy,swapPolicyHash,swapConsent,recordSwapConsent,exportSwaps } from '../services/shift-swaps-privacy.service.js';
import { shiftCatalog } from '../services/shift-catalog.service.js';
import { board,createRequest,previewProposal,propose,cancelRequest,proposalAction,previewCalendar,applyCalendar,setPrefs } from '../services/shift-swaps.service.js';
const router=Router();
router.use((_req,res,next)=>{res.set('Cache-Control','no-store, private');next();});
router.get('/consent',(req,res)=>res.json({policy:swapPolicy,hash:swapPolicyHash,state:swapConsent(req.user.id),eligible:['captain','sailor'].includes(req.user.professional_role)}));
router.put('/consent',(req,res)=>{
 if(req.body.choice==='accept'&&!['captain','sailor'].includes(req.user.professional_role))return res.status(403).json({error:'Funzione non disponibile per questa qualifica.'});
 if(!recordSwapConsent(req.user.id,req.body.choice,req.body.version,req.body.hash))return res.status(400).json({error:'Scelta non valida. Rileggi l’informativa.'});
 res.json({state:swapConsent(req.user.id)});
});
router.get('/export',(req,res)=>res.attachment('miei-cambi.json').json(exportSwaps(req.user.id)||{}));
router.use((req,res,next)=>{
 if(swapConsent(req.user.id).choice!=='accept'||!['captain','sailor'].includes(req.user.professional_role))return res.status(403).json({error:'Attiva il consenso dedicato.'});
 next();
});
router.get('/catalog',(_req,res)=>res.json(shiftCatalog.map(t=>({code:t.codice,line:t.linea,from:t.valido_dal,to:t.valido_al,start:t.inizio,end:t.fine}))));
const call=fn=>(req,res,next)=>{try{res.json(fn(req));}catch(e){if(e.swapStatus)return res.status(e.swapStatus).json({error:e.message});next(e);}};
router.get('/',call(req=>board(req.user.id)));
router.put('/preferences',call(req=>setPrefs(req.user.id,req.body)));
router.post('/requests',call(req=>createRequest(req.user.id,req.body)));
router.post('/requests/:id/preview',call(req=>previewProposal(req.user.id,req.params.id,req.body)));
router.post('/requests/:id/proposals',call(req=>propose(req.user.id,req.params.id,req.body)));
router.post('/requests/:id/cancel',call(req=>cancelRequest(req.user.id,req.params.id)));
router.post('/proposals/:id/action',call(req=>proposalAction(req.user.id,req.params.id,req.body.action)));
router.post('/proposals/:id/calendar-preview',call(req=>previewCalendar(req.user.id,req.params.id)));
router.post('/proposals/:id/calendar',call(req=>applyCalendar(req.user.id,req.params.id,req.body.token)));
export default router;
