import db from '../config/database.js';
import { validShiftColor, colorPreferenceKey } from '../../public/js/shift-colors.js';

export const HOME_PANELS = ['marea','visibilita','flotta','orari','turni','cambi','tpl','documenti'];
export function normalizeHomeOrder(order) {
  return [...new Set([...(Array.isArray(order) ? order.filter(id=>HOME_PANELS.includes(id)) : []), ...HOME_PANELS])];
}
export function preferredShiftColor(userId,shift) {
  const saved=db.prepare('SELECT color FROM user_shift_colors WHERE user_id=? AND preference_key=?').get(userId,colorPreferenceKey(shift.kind,shift.code));
  return validShiftColor(saved?.color)?saved.color:'blue';
}
export function rememberShiftColor(userId, shift) {
  if (!validShiftColor(shift.color)) return;
  db.prepare(`INSERT INTO user_shift_colors(user_id, preference_key, color, uses, updated_at)
    VALUES(?,?,?,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(user_id,preference_key) DO UPDATE SET color=excluded.color, uses=uses+1, updated_at=excluded.updated_at`)
    .run(userId,colorPreferenceKey(shift.kind,shift.code),shift.color);
}
export function userPreferences(userId, includeColors = true) {
  const saved=db.prepare('SELECT home_order FROM user_ui_preferences WHERE user_id=?').get(userId);
  let order=[];try{order=JSON.parse(saved?.home_order || '[]');}catch{}
  return {home_order:normalizeHomeOrder(order), colors:includeColors ? db.prepare(`SELECT preference_key AS key,color,uses,updated_at
    FROM user_shift_colors WHERE user_id=? ORDER BY updated_at DESC,preference_key`).all(userId) : []};
}

export {colorPreferenceKey};
