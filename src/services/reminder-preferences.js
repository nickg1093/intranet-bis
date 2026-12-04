/** Promemoria facoltativi: separati dalle scelte privacy e versionati. */
import db from '../config/database.js';
export const reminderVersions = Object.freeze({ access: '2026-11-22.1', discussion: '2026-11-22.1' });
export function reminderPreferences(userId) {
  const rows = db.prepare('SELECT notice_id, version FROM user_notice_preferences WHERE user_id=?').all(userId);
  return Object.fromEntries(Object.entries(reminderVersions).map(([id, version]) => [id, { version,
    hidden: rows.some(row => row.notice_id === id && row.version === version) }]));
}
export function saveReminderPreference(userId, id, version, hidden) {
  if (!Object.hasOwn(reminderVersions, id) || reminderVersions[id] !== version || typeof hidden !== 'boolean') return false;
  if (hidden) db.prepare(`INSERT INTO user_notice_preferences(user_id,notice_id,version) VALUES(?,?,?)
    ON CONFLICT(user_id,notice_id) DO UPDATE SET version=excluded.version`).run(userId,id,version);
  else db.prepare('DELETE FROM user_notice_preferences WHERE user_id=? AND notice_id=?').run(userId,id);
  return true;
}
