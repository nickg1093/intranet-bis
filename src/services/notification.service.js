/**
 * Centro notifiche mirate: l'utente sceglie cosa ricevere.
 * Nessuna diffusione indiscriminata dei contenuti delle discussioni.
 */
import db, { persistPendingWrites } from '../config/database.js';
import { configuredVapid, sendWebPush, validSub } from './web-push.service.js';
const insert = db.prepare('INSERT OR IGNORE INTO user_notifications (user_id,report_id,boat_id,service_date,event_type,event_key,title,body) VALUES (?,?,?,?,?,?,?,?)');
const trim = db.prepare('DELETE FROM user_notifications WHERE user_id=? AND id NOT IN (SELECT id FROM user_notifications WHERE user_id=? ORDER BY id DESC LIMIT 200)');
const users = db.prepare('SELECT u.id,u.role,u.professional_role,COALESCE(p.chat_replies,1) chat_replies,COALESCE(p.chat_scope,\'favorites\') chat_scope,COALESCE(p.machine_changes,0) machine_changes,COALESCE(p.admin_registrations,1) admin_registrations FROM users u LEFT JOIN notification_preferences p ON p.user_id=u.id WHERE u.active=1 AND u.verified=1 AND u.approved_at IS NOT NULL');
const favorite = db.prepare('SELECT 1 FROM boat_favorites WHERE user_id=? AND boat_id=?');
const consent = db.prepare("SELECT choice FROM privacy_events WHERE user_id=? AND purpose='discussion' ORDER BY id DESC LIMIT 1");
const subsByUser=db.prepare('SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=? ORDER BY id DESC LIMIT 5');
const staleSubscription=db.prepare('DELETE FROM push_subscriptions WHERE endpoint=?');

export function notificationSettings(userId) {
  return db.prepare('SELECT chat_replies,chat_scope,machine_changes,admin_registrations FROM notification_preferences WHERE user_id=?').get(userId)
    || {chat_replies:1,chat_scope:'favorites',machine_changes:0,admin_registrations:1};
}
export function saveNotificationSettings(userId,prefs) {
  db.prepare('INSERT INTO notification_preferences (user_id,chat_replies,chat_scope,machine_changes,admin_registrations) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET chat_replies=excluded.chat_replies,chat_scope=excluded.chat_scope,machine_changes=excluded.machine_changes,admin_registrations=excluded.admin_registrations')
    .run(userId,prefs.chat_replies,prefs.chat_scope,prefs.machine_changes,prefs.admin_registrations);
}
function emitTo(recipients, {actorId,boatId=null,date=null,eventType,eventKey,title,body}) {
  const titleSafe=title.slice(0,110),bodySafe=body.slice(0,250);
  const ids=[];
  db.transaction(()=>{
    for(const user of recipients){
      if(user.id===actorId)continue;
      const result=insert.run(user.id,null,boatId,date,eventType,eventKey,titleSafe,bodySafe);
      if(result.changes){ids.push({userId:user.id,id:Number(result.lastInsertRowid)});trim.run(user.id,user.id);}
    }
  })();
  if(ids.length) queuePush(ids, {eventType,eventKey,boatId,date});
  return ids.length;
}
function queuePush(ids,{eventType,eventKey,boatId,date}) {
  if(!configuredVapid)return;
  // Solo dopo il consolidamento del database cifrato, niente push "fantasma".
  setImmediate(async()=>{
    try {
      await persistPendingWrites();
      for(const item of ids){
        const account=users.all().find(u=>u.id===item.userId);
        if(!account)continue; // account eliminato o disattivato
        if(['chat','reply'].includes(eventType) &&
          (!['captain','inspector'].includes(account.professional_role) ||
            consent.get(item.userId)?.choice!=='accept'))continue;
        if(eventType==='machine'&&!account.machine_changes)continue;
        if(eventType==='registration'&&(account.role!=='admin'||!account.admin_registrations))continue;
        const subs=subsByUser.all(item.userId);
        for(const record of subs){
          const sub={endpoint:record.endpoint,keys:{p256dh:record.p256dh,auth:record.auth}};
          if(!validSub(sub))continue;
          // Nessun testo di chat, autore o altro dato riservato nella schermata di blocco.
          const message={
            title:'Intranet Navigazione',
            body:eventType==='registration'?'Nuovo utente in attesa di approvazione.'
              :eventType==='machine'?'Sono cambiate alcune assegnazioni dei turni macchina.'
              :eventType==='reply'?'Hai ricevuto una risposta a un messaggio.'
              :'Nuova attività in una discussione seguita.',
            tag:'intranet-'+eventType+'-'+(boatId||date||'admin'),
            url:eventType==='registration'?'/':eventType==='machine'?'/?view=orari'
              :'/?view=flotta&boat='+encodeURIComponent(boatId||''),
            notificationId:item.id
          };
          const res=await sendWebPush(configuredVapid,sub,message);
          if([404,410].includes(res.status))staleSubscription.run(record.endpoint);
        }
      }
    }catch(error){console.warn('Notifiche push non inviate:',error?.message||'errore');}
  });
}
export function notifyChatMessage({id,boatId,actorId,replyTo=null}) {
  const parent=replyTo?db.prepare('SELECT user_id FROM boat_chat_messages WHERE id=? AND boat_id=?').get(replyTo,boatId):null;
  const eligible=users.all().filter(u=>['captain','inspector'].includes(u.professional_role) &&
    consent.get(u.id)?.choice==='accept' && u.id!==actorId);
  const direct=parent?eligible.filter(u=>u.id===parent.user_id && u.chat_replies):[];
  const directIds=new Set(direct.map(u=>u.id));
  const watchers=eligible.filter(u=>!directIds.has(u.id) &&
    (u.chat_scope==='all' || (u.chat_scope==='favorites' && Boolean(favorite.get(u.id,boatId)))));
  const base={actorId,boatId,eventKey:'chat:'+id,
    body:'Apri la discussione dell’imbarcazione per leggere il messaggio.'};
  const replies=emitTo(direct,{...base,eventType:'reply',title:'Risposta a un tuo messaggio'});
  const updates=emitTo(watchers,{...base,eventType:'chat',title:'Nuovo messaggio su una barca seguita'});
  return replies+updates;
}
export function notifyPendingRegistration({userId}) {
  const admins=users.all().filter(u=>u.role==='admin' && u.admin_registrations);
  return emitTo(admins,{actorId:userId,eventType:'registration',eventKey:'register:'+userId,
    title:'Utente da approvare',body:'Una registrazione verificata è in attesa di approvazione.'});
}
export function notifyMachineChanged({actorId,date,eventKey}) {
  const recipients=users.all().filter(u=>u.machine_changes);
  return emitTo(recipients,{actorId,date,eventType:'machine',eventKey,
    title:'Turni macchina aggiornati',body:'Sono cambiate le assegnazioni del giorno '+date+'.'});
}
export function unreadBoatCounts(userId) {
  return db.prepare("SELECT boat_id,COUNT(*) count FROM user_notifications WHERE user_id=? AND read_at IS NULL AND boat_id IS NOT NULL AND event_type IN ('chat','reply') GROUP BY boat_id").all(userId);
}
export function notifyOtherUsers() { return 0; }
