// Conteggio delle durate in minuti interi: evita errori dei numeri decimali.
// Le categorie si sovrappongono (ad esempio un minuto può essere festivo e notturno).
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const minutes = value => TIME.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : null;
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
  const start = minutes(input.start_time), end = minutes(input.end_time);
  const pauseStart = input.break_start ? minutes(input.break_start) : null;
  const pauseEnd = input.break_end ? minutes(input.break_end) : null;
  if (!validDate(input.shift_date) || start == null || end == null || start === end ||
      !/^[\p{L}\p{N} ._/-]{1,32}$/u.test(input.code || '') ||
      typeof input.note !== 'string' || input.note.length > 500 ||
      (pauseStart == null) !== (pauseEnd == null)) return false;
  const finish = end <= start ? end + 1440 : end;
  if (!Number.isSafeInteger(input.paid_minutes) || input.paid_minutes < 0 || input.paid_minutes > finish - start) return false;
  if (pauseStart != null) {
    const from = pauseStart < start ? pauseStart + 1440 : pauseStart;
    const to = pauseEnd <= pauseStart || pauseEnd < start ? pauseEnd + 1440 : pauseEnd;
    if (from < start || to > finish || from >= to || input.paid_minutes !== finish - start - (to - from)) return false;
  }
  return true;
}
export function shiftTotals(shift, regularMinutes = 390) {
  if (!validateShift(shift)) throw new Error('Turno non valido');
  const start = minutes(shift.start_time), end = minutes(shift.end_time);
  const finish = end <= start ? end + 1440 : end;
  let pauseStart = null, pauseEnd = null;
  if (shift.break_start) {
    pauseStart = minutes(shift.break_start);
    if (pauseStart < start) pauseStart += 1440;
    pauseEnd = minutes(shift.break_end);
    if (pauseEnd <= minutes(shift.break_start) || pauseEnd < start) pauseEnd += 1440;
  }
  const allocationKnown = pauseStart != null || shift.paid_minutes === finish - start;
  const total = { worked: shift.paid_minutes, night: allocationKnown ? 0 : null,
    overtime: Math.max(0, shift.paid_minutes - regularMinutes), festive: allocationKnown ? 0 : null,
    festive_night: allocationKnown ? 0 : null, festive_overtime: allocationKnown ? 0 : null };
  let workedSoFar = 0;
  for (let point = start; point < finish; point++) {
    if (pauseStart != null && point >= pauseStart && point < pauseEnd) continue;
    if (!allocationKnown) continue;
    const day = point >= 1440 ? addDays(shift.shift_date, 1) : shift.shift_date;
    const clock = point % 1440;
    const night = clock < 300 || clock >= 1320;
    const festive = isFestive(day);
    const overtime = workedSoFar >= regularMinutes;
    workedSoFar++;
    if (night) total.night++;
    if (overtime) total.overtime++;
    if (festive) total.festive++;
    if (night && festive) total.festive_night++;
    if (overtime && festive) total.festive_overtime++;
  }
  return total;
}
export function sumTotals(shifts, regularMinutes = 390) {
  const result = { worked: 0, night: 0, overtime: 0, festive: 0, festive_night: 0, festive_overtime: 0 };
  for (const shift of shifts) for (const [key, value] of Object.entries(shiftTotals(shift, regularMinutes))) {
    if (result[key] !== null) result[key] = value === null ? null : result[key] + value;
  }
  return result;
}
