// A single authenticated projection of existing event and read engines.
import db from '../config/database.js';
import {discussionNotificationSummary} from './discussion-notification-summary.js';
import {hasDiscussionAccess,canDiscussBoat,authorizedDiscussionMessage} from './discussion-authorization.js';
import {continuityNotices} from './continuity-monitor.js';
import {seasonalNotices} from './seasonal-remote.js';
import {publishedNotices} from './notification-notices.js';
import {hasPrivacyConsent} from './privacy.js';
import {canReadDocument} from './document-authorization.js';
import {swapConsent} from './shift-swaps-privacy.service.js';
import {swapActivity,bundleEngine} from './shift-swaps.service.js';
const labels=Object.freeze({proposed:'Proposta di cambio ricevuta',direct_proposed:'Proposta diretta ricevuta',accept:'Proposta accettata',reject:'Proposta rifiutata',withdraw:'Proposta ritirata',company_yes:'Autorizzazione registrata (storico)',approved:'Cambio autorizzato (storico)',company_no:'Esito negativo (storico)',cancel_agreement:'Accordo ritirato',calendar_applied:'Calendario del collega aggiornato',mail_cc_allow:'Consenso Cc ricevuto',mail_sent_declared:'Mail inviata'});
const bundleLabels={proposed:'Proposta di cambio ricevuta',counter:'Controproposta ricevuta',accept:'Pacchetto accettato',reject:'Proposta rifiutata',cancel:'Cambio annullato',cc_allow:'Consenso Cc ricevuto',cc_revoke:'Consenso Cc revocato',mail_sent:'Richiesta inviata',company_yes:'Esito positivo dichiarato',company_no:'Esito negativo dichiarato',calendar_ready:'Calendario verificato dal collega',calendar_changed:'Calendari da verificare di nuovo',calendar_applied:'Calendari aggiornati'};
const canSwap=u=>['captain','sailor'].includes(u.professional_role)&&swapConsent(u.id).choice==='accept';
const canDiscuss=u=>hasDiscussionAccess(u.id);
const canAdmin=u=>u.role==='admin'&&hasPrivacyConsent(u.id,'administrative');
export function notificationSnapshot(user,documents={available:false,items:[]}){
 const id=user.id,items=[],categories=[],tasks={swaps:0,discussion:0,registration:0,catalog:0};
 let swaps=null,discussions=[];
 if(canSwap(user)){
  categories.push('swaps');swaps=swapActivity(id,{allEvents:true});tasks.swaps=swaps.actions;const bundles=bundleEngine.activity(id);tasks.swaps+=bundles.actions;
  for(const e of bundles.events)if(Object.hasOwn(bundleLabels,e.type))items.push({key:'bundle:'+e.id,category:'swaps',title:bundleLabels[e.type],detail:e.detail,created_at:e.created_at,read:e.read,target:{kind:'swap',id:e.thread_id}});
  for(const e of swaps.events)if(Object.hasOwn(labels,e.type))items.push({key:'swap:'+e.id,category:'swaps',title:labels[e.type],detail:e.code+' · '+e.date,created_at:e.created_at,read:e.read,target:{kind:'swap',id:e.proposal_id}});
 }
 if(canDiscuss(user)){
  categories.push('discussion');
  discussions=discussionNotificationSummary(id);
  for(const boat of discussions){if(!boat.latest_other_id)continue;const read=boat.latest_other_id<=boat.last_read_id;if(!read)tasks.discussion++;
   items.push({key:'discussion:'+boat.id+':'+boat.latest_other_id,category:'discussion',title:'Messaggi nella discussione',detail:boat.nome,created_at:boat.latest_other_at,read,target:{kind:'discussion',id:boat.id}});
  }
 }
 if(canAdmin(user)){
  categories.push('admin');const receipts=new Set(db.prepare('SELECT item_key FROM notification_admin_reads WHERE user_id=?').all(id).map(x=>x.item_key));
  for(const n of [...seasonalNotices(),...continuityNotices()])items.push({...n,category:'admin',read:receipts.has(n.key),target:{kind:'notice'}});
  const pending=db.prepare("SELECT id,nome,cognome,COALESCE(privacy_ack_at,created_at) AS stamp FROM users WHERE active=1 AND verified=1 AND approved_at IS NULL").all();
  const reports=db.prepare("SELECT id,created_at,json_extract(payload_json,'$.codice') AS code FROM shift_catalog_reports WHERE status='pending'").all();
  tasks.registration=pending.length;tasks.catalog=reports.length;
  for(const row of pending){const key='registration:'+row.id+':'+row.stamp;items.push({key,category:'admin',title:'Registrazione da approvare',detail:row.nome+' '+row.cognome,created_at:row.stamp,read:receipts.has(key),target:{kind:'registration',id:row.id}});}
  for(const row of reports){const key='catalog:'+row.id+':'+row.created_at;items.push({key,category:'admin',title:'Turno mancante segnalato',detail:row.code||'Turno da verificare',created_at:row.created_at,read:receipts.has(key),target:{kind:'catalog',id:row.id}});}
 }
 const noticeReads=new Set(db.prepare('SELECT notice_id FROM notification_notice_reads WHERE user_id=?').all(id).map(x=>x.notice_id));
 categories.push('documents');
 for(const item of documents.items)if(canReadDocument(id,{id:item.target.id,visible:true}))items.push({...item,read:noticeReads.has(item.key)});
 const homeShown=new Set(db.prepare('SELECT notice_id FROM notification_notice_presentations WHERE user_id=?').all(id).map(x=>x.notice_id));
 for(const notice of publishedNotices()){
  if(notice.category==='operational'&&!hasPrivacyConsent(id,'operational'))continue;
  if(!categories.includes(notice.category))categories.push(notice.category);
  items.push({key:'notice:'+notice.id,category:notice.category,title:notice.title,detail:notice.detail,created_at:notice.created_at,read:noticeReads.has(notice.id),target:{kind:'notice',...(notice.section?{section:notice.section}: {})},...(notice.action_label?{action_label:notice.action_label}:{}),...(notice.home_once?{home_once:true,home_shown:homeShown.has(notice.id)}:{})});
 }
 items.sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))||b.key.localeCompare(a.key));
 return {account_id:id,categories,documents_available:documents.available,items,unread:items.filter(i=>!i.read).length,tasks,discussions,swaps};
}
export function readNotifications(user,body,documents){
 if(body?.account_id!==user.id||!Array.isArray(body.keys)||body.keys.length>500||body.keys.some(k=>typeof k!=='string'||k.length>160))throw Object.assign(Error('Richiesta non valida per questo account.'),{status:400});
 return db.transaction(()=>{
  const snapshot=notificationSnapshot(user,documents),allowed=new Map(snapshot.items.map(i=>[i.key,i]));
  const swapRead=db.prepare('INSERT OR IGNORE INTO shift_swap_activity_reads(user_id,event_id) VALUES(?,?)');
  const bundleRead=db.prepare('INSERT OR IGNORE INTO shift_swap_thread_reads(user_id,event_id) VALUES(?,?)');
  const discussionRead=db.prepare('INSERT INTO user_discussion_reads(user_id,boat_id,last_read_id) VALUES(?,?,?) ON CONFLICT(user_id,boat_id) DO UPDATE SET last_read_id=excluded.last_read_id WHERE excluded.last_read_id>user_discussion_reads.last_read_id');
  const adminRead=db.prepare('INSERT OR IGNORE INTO notification_admin_reads(user_id,item_key) VALUES(?,?)');
  const noticeRead=db.prepare('INSERT OR IGNORE INTO notification_notice_reads(user_id,notice_id) VALUES(?,?)');
  for(const key of new Set(body.keys)){
   const item=allowed.get(key);
   if(item?.read)continue;
   if(item?.category==='swaps'){if(key.startsWith('bundle:'))bundleRead.run(user.id,Number(key.split(':')[1]));else swapRead.run(user.id,Number(key.split(':')[1]));}
   if(item?.category==='admin')adminRead.run(user.id,key);
   if(item?.target.kind==='notice')noticeRead.run(user.id,key.slice(7));
   if(item?.target.kind==='document')noticeRead.run(user.id,key);
   // A newer message arriving between refresh and click must remain unread.
   // An older snapshot is accepted only for an existing non-deleted colleague
   // message in a discussion the authenticated user may access.
   if(canDiscuss(user)&&/^discussion:\d+:\d+$/.test(key)){
    const [,boat,message]=key.split(':').map(Number);
    const record=authorizedDiscussionMessage(user.id,message,boat);
    if(record&&!record.deleted_at&&record.user_id!==user.id&&canDiscussBoat(user.id,'mark_read',boat))discussionRead.run(user.id,boat,message);
   }
  }
  return notificationSnapshot(user,documents);
 })();
}

 // Claim one Home presentation independently of read receipts.
 export function claimHomeNotice(user,body){
  if(body?.account_id!==user.id||typeof body.key!=='string'||body.key.length>160)throw Object.assign(Error('Richiesta non valida per questo account.'),{status:400});
  return db.transaction(()=>{
   const item=notificationSnapshot(user).items.find(x=>x.key===body.key&&x.target.kind==='notice'&&x.home_once);
   if(!item||item.read||item.home_shown)return {account_id:user.id,item:null};
   const result=db.prepare('INSERT OR IGNORE INTO notification_notice_presentations(user_id,notice_id) VALUES(?,?)').run(user.id,item.key.slice(7));
   return {account_id:user.id,item:result.changes===1?{...item,home_shown:true}:null};
  })();
 }
