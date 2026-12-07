import db from '../config/database.js';
import {discussionProjection} from './discussion-authorization.js';
let cleanedAt=0;
/** The same retention policy applies to the chat and the notification projection. */
export function expireDiscussionMessages(){
 if(Date.now()-cleanedAt<=3600000)return;
 db.prepare(`WITH RECURSIVE chain(id, root_id) AS (
      SELECT id, id FROM boat_chat_messages WHERE reply_to IS NULL
      UNION ALL SELECT m.id, c.root_id FROM boat_chat_messages m JOIN chain c ON m.reply_to=c.id
    ), expired AS (
      SELECT c.root_id FROM chain c JOIN boat_chat_messages m ON m.id=c.id
      GROUP BY c.root_id HAVING MAX(m.created_at) < datetime('now','-30 days')
    ) UPDATE boat_chat_messages SET body='', deleted_at=COALESCE(deleted_at,CURRENT_TIMESTAMP)
      WHERE id IN (SELECT id FROM chain WHERE root_id IN (SELECT root_id FROM expired)) AND body<>''`).run();
 cleanedAt=Date.now();
}
export function discussionNotificationSummary(id){
 expireDiscussionMessages();
 return discussionProjection(id);
}
