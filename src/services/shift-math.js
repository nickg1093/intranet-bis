// Conteggio delle durate in minuti interi: evita errori dei numeri decimali.
// Come nel foglio Excel: ore notturne dall'intervallo, straordinario dalle ore retribuite.
// Le categorie si sovrappongono (un minuto può essere festivo e notturno).
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const minutes = value => TIME.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : null;
export const ABSENCE_KINDS = Object.freeze({ rest: 'Riposo', comp_rest: 'Riposo compensativo', vacation: 'Ferie', leave: 'Congedo', sickness: 'Malattia', injury: 'Infortunio' });
export function validDate(value) {
  if (!DATE.test(value)) return false;
  const day = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(day.valueOf()) && day.toISOString().slice(0, 10) === value;
}
export function addDays(value, days) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = (h + l - 7 * m + 114) % 31 + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
export function isFestive(date) {
  const year = Number(date.slice(0, 4));
  const fixed = new Set(['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08', '12-25', '12-26']);
  return new Date(`${date}T12:00:00Z`).getUTCDay() === 0 || fixed.has(date.slice(5)) ||
    date === easter(year) || date === addDays(easter(year), 1);
}
export function validateShift(input) {
  if (input.kind && input.kind !== 'work') return Object.hasOwn(ABSENCE_KINDS, input.kind) && validDate(input.shift_date) &&
    input.code === ABSENCE_KINDS[input.kind] && input.paid_minutes === 0 &&
    typeof input.note === 'string' && input.note.length <= 500;
  const start = minutes(input.start_time), end = minutes(input.end_time);
  if (!validDate(input.shift_date) || start == null || end == null || start === end ||
      !/^[\p{L}\p{N} ._/-]{1,32}$/u.test(input.code || '') ||
      typeof input.note !== 'string' || input.note.length > 500) return false;
  const finish = end <= start ? end + 1440 : end;
  if (!Number.isSafeInteger(input.paid_minutes) || input.paid_minutes < 0 || input.paid_minutes > finish - start) return false;
  return true;
}
export function shiftTotals(shift, regularMinutes = 390) {
  if (!validateShift(shift)) throw new Error('Turno non valido');
  if (shift.kind && shift.kind !== 'work') return { worked: 0, night: 0,
    overtime: shift.kind === 'comp_rest' ? -regularMinutes : 0, compensatory: shift.kind === 'comp_rest' ? regularMinutes : 0,
    festive: 0, festive_night: 0, festive_overtime: 0 };
  const start = minutes(shift.start_time), end = minutes(shift.end_time);
  const finish = end <= start ? end + 1440 : end;
  const total = { worked: shift.paid_minutes, night: 0, compensatory: 0,
    overtime: Math.max(0, shift.paid_minutes - regularMinutes), festive: 0,
    festive_night: 0, festive_overtime: 0 };
  let rawFestiveOvertime = 0;
  for (let point = start; point < finish; point++) {
    const day = point >= 1440 ? addDays(shift.shift_date, 1) : shift.shift_date;
    const clock = point % 1440;
    const night = clock < 300 || clock >= 1320;
    const festive = isFestive(day);
    const overtime = point - start >= regularMinutes;
    if (night) total.night++;
    if (festive) total.festive++;
    if (night && festive) total.festive_night++;
    if (overtime && festive) rawFestiveOvertime++;
  }
  // Le ore pagate possono essere inferiori alla presenza: non attribuiamo più
  // minuti retribuiti di quanti risultino dal prospetto.
  total.night = Math.min(total.night, total.worked);
  total.festive = Math.min(total.festive, total.worked);
  total.festive_night = Math.min(total.festive_night, total.night, total.festive);
  total.festive_overtime = Math.min(rawFestiveOvertime, total.overtime, total.festive);
  return total;
}
export function sumTotals(shifts, regularMinutes = 390) {
  const result = { worked: 0, night: 0, overtime: 0, compensatory: 0, festive: 0, festive_night: 0, festive_overtime: 0 };
  for (const shift of shifts) for (const [key, value] of Object.entries(shiftTotals(shift, regularMinutes))) {
    result[key] += value;
  }
  return result;
}
