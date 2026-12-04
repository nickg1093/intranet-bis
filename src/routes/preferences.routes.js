import { Router } from 'express';
import { setAccountTheme } from '../services/shift-swaps.service.js';
import db from '../config/database.js';
import { HOME_PANELS, normalizeHomeOrder, userPreferences } from '../services/user-preferences.js';
import { privacyState, requirePrivacy } from '../services/privacy.js';
import {validShiftColor} from '../../public/js/shift-colors.js';
const router=Router();
router.use((req,res,next)=>{res.set('Cache-Control','private, no-store');const expected=req.get('X-Preference-Account');if(expected!==undefined&&expected!==String(req.user.id))return res.status(409).json({error:'Account cambiato. Ricarica l’area personale.'});next();});
router.put('/theme',(req,res,next)=>{if(req.body.account_id!==req.user.id)return res.status(409).json({error:'Account cambiato.'});try{res.json(setAccountTheme(req.user.id,req.body));}catch(e){if(e.swapStatus)return res.status(e.swapStatus).json({error:e.message});next(e);}});
router.get('/',(req,res)=>res.json(userPreferences(req.user.id,privacyState(req.user.id).calendar.choice==='accept')));
router.put('/home',(req,res)=>{
  const order=req.body.home_order;
  if(!Array.isArray(order) || order.length>HOME_PANELS.length || order.some(id=>!HOME_PANELS.includes(id)) || new Set(order).size!==order.length)
    return res.status(400).json({error:'Ordine dei pannelli non valido.'});
  const normalized=normalizeHomeOrder(order);
  db.prepare('INSERT INTO user_ui_preferences(user_id,home_order) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET home_order=excluded.home_order')
    .run(req.user.id,JSON.stringify(normalized));
  res.json({home_order:normalized});
});
router.delete('/colors',requirePrivacy('calendar'),(req,res)=>{
  db.prepare('DELETE FROM user_shift_colors WHERE user_id=?').run(req.user.id);
  res.json({colors:[]});
});
router.put('/colors/:key',requirePrivacy('calendar'),(req,res)=>{
  if(!validShiftColor(req.body.color))return res.status(400).json({error:'Colore non valido.'});
  const updated=db.prepare("UPDATE user_shift_colors SET color=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id=? AND preference_key=?")
    .run(req.body.color,req.user.id,req.params.key);
  if(!updated.changes)return res.status(404).json({error:'Preferenza non trovata.'});
  res.json({saved:true});
});
router.delete('/colors/:key',requirePrivacy('calendar'),(req,res)=>{
  db.prepare('DELETE FROM user_shift_colors WHERE user_id=? AND preference_key=?').run(req.user.id,req.params.key);
  res.json({removed:true});
});
export default router;
