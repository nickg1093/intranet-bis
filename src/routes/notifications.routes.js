import {Router} from 'express';
import {notificationSnapshot,readNotifications,claimHomeNotice} from '../services/notifications.service.js';
import {documentNotifications} from '../services/document-notifications.js';
const router=Router();
router.use((req,res,next)=>{
 res.set('Cache-Control','private, no-store');const expected=req.get('X-Notification-Account');
 if(expected!==undefined&&expected!==String(req.user.id))return res.status(409).json({error:'Account cambiato. Ricarica l’area personale.'});
 next();
});
router.get('/',async(req,res,next)=>{try{res.json(notificationSnapshot(req.user,await documentNotifications()));}catch(e){next(e);}});
router.post('/read',async(req,res,next)=>{try{res.json(readNotifications(req.user,req.body,await documentNotifications()));}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}});
router.post('/home-presentation',(req,res,next)=>{try{res.json(claimHomeNotice(req.user,req.body));}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e);}});
export default router;
