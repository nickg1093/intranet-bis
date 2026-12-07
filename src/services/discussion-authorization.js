import db from '../config/database.js';
import {authorization} from './authorization-runtime.js';

// Il pubblico è conservato sul record, non ricostruito dal ruolo del lettore.
// La migrazione conserva il pubblico dichiarato in v137; non include marinai.
// L'estensione documentata a un nuovo pubblico resta da autorizzare.
const legacyAudience=Object.freeze(['captain','inspector']);
if(!db.prepare('PRAGMA table_info(boat_chat_messages)').all().some(c=>c.name==='audience_json')){
 db.transaction(()=>{db.exec("ALTER TABLE boat_chat_messages ADD COLUMN audience_json TEXT NOT NULL DEFAULT '[\"captain\",\"inspector\"]' CHECK(json_valid(audience_json) AND json_type(audience_json)='array')");})();
}
if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='discussion_audience_events'").get())db.exec(`CREATE TABLE discussion_audience_events(
 id INTEGER PRIMARY KEY AUTOINCREMENT,message_id INTEGER NOT NULL REFERENCES boat_chat_messages(id) ON DELETE CASCADE,
 qualification TEXT NOT NULL CHECK(qualification IN ('sailor','captain','inspector')),
 actor_id INTEGER NOT NULL,approval_reference TEXT NOT NULL,reason TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(message_id,qualification)
 )`);
const validId=n=>Number.isSafeInteger(n)&&n>0;
const key=action=>'discussion.'+action;
export const hasRequestedDiscussion=id=>authorization.potentialScopes(id,key('read'),{ignorePrivacy:true}).length>0;
export const hasDiscussionAccess=id=>authorization.potentialScopes(id,key('read')).length>0;
export const canDiscussBoat=(id,action,boatId)=>validId(boatId)&&authorization.decide(id,key(action),String(boatId)).effective;
export function discussionBoatPermissions(id,boatId){
 return Object.fromEntries(['read','history','publish','reply','moderate','mark_read'].map(a=>[a,canDiscussBoat(id,a,boatId)]));
}
export function discussionAccess(id){
 return {available:hasRequestedDiscussion(id),moderate:authorization.decide(id,'discussion.moderate','*',{},null,true).effective,write_available:['publish','reply'].some(a=>authorization.potentialScopes(id,key(a),{ignorePrivacy:true}).length>0),revision:authorization.revision()};
}
function audienceContext(id){
 const user=db.prepare('SELECT professional_role FROM users WHERE id=?').get(id);
 const boats=db.prepare('SELECT id FROM boats').all().map(b=>b.id);
 const read=boats.filter(boat=>canDiscussBoat(id,'read',boat));
 const history=read.filter(boat=>canDiscussBoat(id,'history',boat));
 return {id,qualification:user?.professional_role||'',read,history};
}
// Il perimetro e il pubblico sono applicati prima di ranking, ricerca e LIMIT.
// Le citazioni possono leggere solo la stessa proiezione autorizzata.
function visibleQuery(ctx){
 const sql=`WITH visible AS (
  SELECT m.*,b.nome AS boat_name,u.nome||' '||u.cognome AS author,u.professional_role AS qualification
  FROM boat_chat_messages m JOIN boats b ON b.id=m.boat_id JOIN users u ON u.id=m.user_id
  WHERE m.boat_id IN (SELECT value FROM json_each(?))
   AND (m.user_id=? OR EXISTS(SELECT 1 FROM json_each(m.audience_json) WHERE value=?
    AND (value IN ('captain','inspector') OR EXISTS(SELECT 1 FROM discussion_audience_events e WHERE e.message_id=m.id AND e.qualification=value))))
   AND (m.deleted_at IS NULL OR (m.body<>'' AND EXISTS(
    SELECT 1 FROM boat_chat_messages child WHERE child.reply_to=m.id AND child.deleted_at IS NULL
    AND (child.user_id=? OR EXISTS(SELECT 1 FROM json_each(child.audience_json) WHERE value=?
    AND (value IN ('captain','inspector') OR EXISTS(SELECT 1 FROM discussion_audience_events e WHERE e.message_id=child.id AND e.qualification=value)))))))
 ), ranked AS (SELECT *,ROW_NUMBER() OVER(PARTITION BY boat_id ORDER BY id DESC) AS rank FROM visible),
 accessible AS (SELECT * FROM ranked WHERE rank<=40 OR boat_id IN (SELECT value FROM json_each(?)))`;
 return {sql,args:[JSON.stringify(ctx.read),ctx.id,ctx.qualification,ctx.id,ctx.qualification,JSON.stringify(ctx.history)]};
}
export function discussionMessagePage(id,{boatId=null,before=null,q=''}={}){
 const ctx=audienceContext(id),{sql,args}=visibleQuery(ctx);
 const where=['(? IS NULL OR m.boat_id=?)','(? IS NULL OR m.id<?)',"(?='' OR (m.deleted_at IS NULL AND instr(lower(m.body),lower(?))>0))"];
 if(before!==null)where.push('m.boat_id IN (SELECT value FROM json_each(?))');
 const values=[...args,boatId,boatId,before,before,q,q,...(before!==null?[JSON.stringify(ctx.history)]:[])];
 const rows=db.prepare(sql+` SELECT m.id,m.boat_id,m.boat_name,m.body,m.created_at,m.edited_at,m.user_id,m.author,m.qualification,m.deleted_at,
  CASE WHEN p.id IS NOT NULL THEN m.reply_to ELSE NULL END AS reply_to,
  CASE WHEN p.deleted_at IS NULL THEN substr(p.body,1,180) ELSE NULL END AS reply_preview
  FROM accessible m LEFT JOIN accessible p ON p.id=m.reply_to WHERE `+where.join(' AND ')+' ORDER BY m.id DESC LIMIT 41').all(...values);
 const items=rows.slice(0,40).map(row=>row.deleted_at?{...row,body:'Messaggio rimosso'}:row);
 return {items,nextBefore:rows.length>40&&ctx.history.some(b=>boatId===null||b===boatId)?items.at(-1).id:null,
  ...(boatId!==null?{permissions:discussionBoatPermissions(id,boatId)}:{}),authorization_revision:authorization.revision()};
}
export function authorizedDiscussionMessage(id,messageId,boatId=null){
 if(!validId(messageId))return null;
 const ctx=audienceContext(id),{sql,args}=visibleQuery(ctx);
 return db.prepare(sql+' SELECT id,boat_id,user_id,audience_json,deleted_at FROM accessible WHERE id=? AND (? IS NULL OR boat_id=?)').get(...args,messageId,boatId,boatId)||null;
}
export function discussionProjection(id){
 const ctx=audienceContext(id),{sql,args}=visibleQuery(ctx);
 const items=db.prepare(sql+` SELECT b.id,b.nome,MAX(m.id) AS latest_id,
  MAX(CASE WHEN m.user_id<>? THEN m.id END) AS latest_other_id,
  MAX(CASE WHEN m.user_id<>? THEN m.created_at END) AS latest_other_at,
  MAX(m.created_at) AS latest_at,COUNT(m.id) AS message_count,COALESCE(r.last_read_id,0) AS last_read_id
  FROM boats b LEFT JOIN accessible m ON m.boat_id=b.id AND m.deleted_at IS NULL
  LEFT JOIN user_discussion_reads r ON r.boat_id=b.id AND r.user_id=?
  WHERE b.id IN (SELECT value FROM json_each(?))
  GROUP BY b.id ORDER BY COUNT(m.id) DESC,b.nome COLLATE NOCASE,b.id`).all(...args,id,id,id,JSON.stringify(ctx.read));
 return items.map(b=>({...b,permissions:discussionBoatPermissions(id,b.id)}));
}
export function discussionTotals(id){
 const ctx=audienceContext(id),{sql,args}=visibleQuery(ctx);
 return {total:db.prepare(sql+' SELECT COUNT(*) AS n FROM accessible WHERE deleted_at IS NULL').get(...args).n,
  latest:db.prepare(sql+' SELECT boat_name,created_at FROM accessible WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(...args)||null};
}
export function publicationAudience(parent=null){
 // Una risposta non estende la platea del messaggio citato. La policy in uso
 // consente soltanto la pubblicazione verso comandante e ispettore.
 if(!parent)return JSON.stringify(legacyAudience);
 const existing=JSON.parse(parent.audience_json);
 return JSON.stringify(legacyAudience.filter(q=>existing.includes(q)));
}
