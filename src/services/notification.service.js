import db from '../config/database.js';

// Conserva sul database le notifiche personali degli altri account verificati.
// Ne restano al massimo 300 per account per evitare crescita illimitata.
export function notifyOtherUsers({ actorId, reportId, eventType, title, body }) {
  const recipients = db.prepare('SELECT id FROM users WHERE verified = 1 AND id <> ?').all(actorId);
  const insert = db.prepare(`
    INSERT INTO user_notifications (user_id, report_id, event_type, title, body)
    VALUES (?, ?, ?, ?, ?)
  `);
  const trim = db.prepare(`
    DELETE FROM user_notifications
    WHERE user_id = ? AND id NOT IN (
      SELECT id FROM user_notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 300
    )
  `);
  const save = db.transaction(() => {
    for (const user of recipients) {
      insert.run(user.id, reportId, eventType, title.slice(0, 120), body.slice(0, 500));
      trim.run(user.id, user.id);
    }
  });
  save();
}
