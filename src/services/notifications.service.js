// A single authenticated projection of existing event and read engines.
import db from '../config/database.js';
import {hasPrivacyConsent} from './privacy.js';
import {swapConsent} from './shift-swaps-privacy.service.js';
import {swapActivity} from './shift-swaps.service.js';
const labels=Object.freeze({proposed:'Proposta di cambio ricevuta',direct_proposed:'Proposta diretta ricevuta',accept:'Proposta accettata',reject:'Proposta rifiutata',withdraw:'Proposta ritirata',company_yes:'Autorizzazione registrata (storico)',approved:'Cambio autorizzato (storico)',company_no:'Esito negativo (storico)',cancel_agreement:'Accordo ritirato',calendar_applied:'Calendario del collega aggiornato',mail_cc_allow:'Consenso Cc ricevuto',mail_sent_declared:'Mail inviata'});
const canSwap=u=>['captain','sailor'].includes(u.professional_role)&&swapConsent(u.id).choice==='accept';
const canDiscuss=u=>['captain','inspector'].includes(u.professional_role)&&hasPrivacyConsent(u.id,'discussion');
const canAdmin=u=>u.role==='admin'&&hasPrivacyConsent(u.id,'administrative');
export function notificationSnapshot(user){
 const id=user.id,items=[],categories=[],tasks={swaps:0,discussion:0,registration:0,catalog:0};
 let swaps=null,discussions=[];
 if(canSwap(user)){
  categories.push('swaps');swaps=swapActivity(id,{allEvents:true});tasks.swaps=swaps.actions;
  for(const e of swaps.events)if(Object.hasOwn(labels,e.type))items.push({key:'swap:'+e.id,category:'swaps',title:labels[e.type],detail:e.code+' · '+e.date,created_at:e.created_at,read:e.read,target:{kind:'swap',id:e.proposal_id}});
 }
 if(canDiscuss(user)){
  categories.push('discussion');
  discussions=db.prepare(`SELECT b.id,b.nome,MAX(m.id) AS latest_id,
    MAX(CASE WHEN m.user_id<>? THEN m.id END) AS latest_other_id,
    MAX(CASE WHEN m.user_id<>? THEN m.created_at END) AS latest_other_at,
    MAX(m.created_at) AS latest_at,COUNT(m.id) AS message_count,COALESCE(r.last_read_id,0) AS last_read_id
    FROM boats b LEFT JOIN boat_chat_messages m ON m.boat_id=b.id AND m.deleted_at IS NULL
    LEFT JOIN user_discussion_reads r ON r.boat_id=b.id AND r.user_id=?
    GROUP BY b.id ORDER BY COUNT(m.id) DESC,b.nome COLLATE NOCASE,b.id`).all(id,id,id);
  for(const boat of discussions){if(!boat.latest_other_id)continue;const read=boat.latest_other_id<=boat.last_read_id;if(!read)tasks.discussion++;
   items.push({key:'discussion:'+boat.id+':'+boat.latest_other_id,category:'discussion',title:'Messaggi nella discussione',detail:boat.nome,created_at:boat.latest_other_at,read,target:{kind:'discussion',id:boat.id}});
  }
 }
 if(canAdmin(user)){
  categories.push('admin');const receipts=new Set(db.prepare('SELECT item_key FROM notification_admin_reads WHERE user_id=?').all(id).map(x=>x.item_key));
  const pending=db.prepare("SELECT id,nome,cognome,COALESCE(privacy_ack_at,created_at) AS stamp FROM users WHERE active=1 AND verified=1 AND approved_at IS NULL").all();
  const reports=db.prepare("SELECT id,created_at,json_extract(payload_json,'$.codice') AS code FROM shift_catalog_reports WHERE status='pending'").all();
  tasks.registration=pending.length;tasks.catalog=reports.length;
  for(const row of pending){const key='registration:'+row.id+':'+row.stamp;items.push({key,category:'admin',title:'Registrazione da approvare',detail:row.nome+' '+row.cognome,created_at:row.stamp,read:receipts.has(key),target:{kind:'registration',id:row.id}});}
  for(const row of reports){const key='catalog:'+row.id+':'+row.created_at;items.push({key,category:'admin',title:'Turno mancante segnalato',detail:row.code||'Turno da verificare',created_at:row.created_at,read:receipts.has(key),target:{kind:'catalog',id:row.id}});}
 }
 items.sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))||b.key.localeCompare(a.key));
 return {account_id:id,categories,items,unread:items.filter(i=>!i.read).length,tasks,discussions,swaps};
}
export function readNotifications(user,body){
 if(body?.account_id!==user.id||!Array.isArray(body.keys)||body.keys.length>500||body.keys.some(k=>typeof k!=='string'||k.length>160))throw Object.assign(Error('Richiesta non valida per questo account.'),{status:400});
 return db.transaction(()=>{
  const snapshot=notificationSnapshot(user),allowed=new Map(snapshot.items.map(i=>[i.key,i]));
  const swapRead=db.prepare('INSERT OR IGNORE INTO shift_swap_activity_reads(user_id,event_id) VALUES(?,?)');
  const discussionRead=db.prepare('INSERT INTO user_discussion_reads(user_id,boat_id,last_read_id) VALUES(?,?,?) ON CONFLICT(user_id,boat_id) DO UPDATE SET last_read_id=excluded.last_read_id WHERE excluded.last_read_id>user_discussion_reads.last_read_id');
  const adminRead=db.prepare('INSERT OR IGNORE INTO notification_admin_reads(user_id,item_key) VALUES(?,?)');
  for(const key of new Set(body.keys)){
   const item=allowed.get(key);
   if(item?.read)continue;
   if(item?.category==='swaps')swapRead.run(user.id,Number(key.split(':')[1]));
   if(item?.category==='admin')adminRead.run(user.id,key);
   // A newer message arriving between refresh and click must remain unread.
   // An older snapshot is accepted only for an existing non-deleted colleague
   // message in a discussion the authenticated user may access.
   if(canDiscuss(user)&&/^discussion:\d+:\d+$/.test(key)){
    const [,boat,message]=key.split(':').map(Number);
    if(db.prepare('SELECT 1 FROM boat_chat_messages WHERE id=? AND boat_id=? AND user_id<>? AND deleted_at IS NULL').get(message,boat,user.id))discussionRead.run(user.id,boat,message);
   }
  }
  return notificationSnapshot(user);
 })();
}
