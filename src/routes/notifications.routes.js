import { Router } from 'express';
import db from '../config/database.js';
import { publicPushKey, validSub } from '../services/web-push.service.js';
import { notificationSettings, saveNotificationSettings, unreadBoatCounts } from '../services/notification.service.js';
const router=Router();

router.get('/',(req,res)=>{
  const items=db.prepare('SELECT id,boat_id,service_date,report_id,event_type,title,body,read_at,created_at FROM user_notifications WHERE user_id=? ORDER BY id DESC LIMIT 80').all(req.user.id);
  const unread=db.prepare('SELECT COUNT(*) count FROM user_notifications WHERE user_id=? AND read_at IS NULL').get(req.user.id).count;
  res.set('Cache-Control','no-store, private').json({items,unread,boatUnread:unreadBoatCounts(req.user.id)});
});
router.get('/settings',(req,res)=>{
  const prefs=notificationSettings(req.user.id);
  const devices=db.prepare('SELECT COUNT(*) count FROM push_subscriptions WHERE user_id=?').get(req.user.id).count;
  res.set('Cache-Control','no-store, private').json({
    preferences:{...prefs,
      admin_registrations:req.user.role==='admin'?prefs.admin_registrations:0,
      ...( ['captain','inspector'].includes(req.user.professional_role) ? {} : {chat_scope:'none',chat_replies:0})},
    push:{enabled:Boolean(publicPushKey()),key:publicPushKey(),devices},
    role:req.user.role,professional_role:req.user.professional_role
  });
});
router.put('/settings',(req,res)=>{
  const p=req.body;
  if(!p || typeof p!=='object' || [p.chat_replies,p.machine_changes,p.admin_registrations].some(v=>v!==0&&v!==1) ||
    !['none','favorites','all'].includes(p.chat_scope))
    return res.status(400).json({error:'Preferenze non valide.'});
  const professional=['captain','inspector'].includes(req.user.professional_role);
  saveNotificationSettings(req.user.id,{
    chat_replies:professional?p.chat_replies:0,chat_scope:professional?p.chat_scope:'none',
    machine_changes:p.machine_changes,admin_registrations:req.user.role==='admin'?p.admin_registrations:0
  });
  res.json({success:true});
});
router.post('/push/subscription',(req,res)=>{
  const key=publicPushKey();
  if(!key)return res.status(503).json({error:'Notifiche push non ancora configurate sul server. Le notifiche interne restano disponibili.'});
  const sub=req.body;
  if(!validSub(sub))return res.status(400).json({error:'Iscrizione del dispositivo non valida.'});
  db.transaction(()=>{
    db.prepare("INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth) VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,last_seen_at=CURRENT_TIMESTAMP WHERE user_id<>excluded.user_id OR p256dh<>excluded.p256dh OR auth<>excluded.auth OR last_seen_at<datetime('now','-7 days')")
      .run(req.user.id,sub.endpoint,sub.keys.p256dh,sub.keys.auth);
    db.prepare('DELETE FROM push_subscriptions WHERE user_id=? AND id NOT IN (SELECT id FROM push_subscriptions WHERE user_id=? ORDER BY id DESC LIMIT 5)').run(req.user.id,req.user.id);
  })();
  res.json({success:true});
});
router.delete('/push/subscription',(req,res)=>{
  const endpoint=req.body?.endpoint;
  if(typeof endpoint!=='string'||endpoint.length>1200)return res.status(400).json({error:'Dispositivo non valido.'});
  db.prepare('DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?').run(req.user.id,endpoint);
  res.json({success:true});
});
router.post('/boat/:id/read',(req,res)=>{
  const boatId=Number(req.params.id);
  if(!Number.isSafeInteger(boatId)||boatId<1)return res.status(400).json({error:'Imbarcazione non valida.'});
  db.prepare("UPDATE user_notifications SET read_at=CURRENT_TIMESTAMP WHERE user_id=? AND boat_id=? AND read_at IS NULL AND event_type IN ('chat','reply')").run(req.user.id,boatId);
  res.json({success:true});
});
router.post('/read-all',(req,res)=>{
  db.prepare('UPDATE user_notifications SET read_at=CURRENT_TIMESTAMP WHERE user_id=? AND read_at IS NULL').run(req.user.id);
  res.json({success:true});
});
router.post('/:id/read',(req,res)=>{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Notifica non valida.'});
  db.prepare('UPDATE user_notifications SET read_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?').run(id,req.user.id);
  res.json({success:true});
});
router.delete('/read',(req,res)=>{
  db.prepare('DELETE FROM user_notifications WHERE user_id=? AND read_at IS NOT NULL').run(req.user.id);
  res.json({success:true});
});
export default router;
