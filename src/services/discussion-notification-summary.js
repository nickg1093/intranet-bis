import db from '../config/database.js';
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
   return db.prepare(`SELECT b.id,b.nome,MAX(m.id) AS latest_id,
    MAX(CASE WHEN m.user_id<>? THEN m.id END) AS latest_other_id,
    MAX(CASE WHEN m.user_id<>? THEN m.created_at END) AS latest_other_at,
    MAX(m.created_at) AS latest_at,COUNT(m.id) AS message_count,COALESCE(r.last_read_id,0) AS last_read_id
    FROM boats b LEFT JOIN boat_chat_messages m ON m.boat_id=b.id AND m.deleted_at IS NULL
    LEFT JOIN user_discussion_reads r ON r.boat_id=b.id AND r.user_id=?
    GROUP BY b.id ORDER BY COUNT(m.id) DESC,b.nome COLLATE NOCASE,b.id`).all(id,id,id);
}
