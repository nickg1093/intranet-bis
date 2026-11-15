// Conteggio delle durate in minuti interi: evita errori dei numeri decimali.
// Come nel foglio Excel: ore notturne dall'intervallo, ore del prospetto per
// il totale giornaliero, e compensazione mensile delle giornate sotto 6h30.
// Le fasce si sovrappongono: un minuto festivo può anche essere notturno.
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
const NATIONAL = new Map([
  ['01-01', ['Capodanno', 'Capodanno']], ['01-06', ['Epifania', 'Epifania']],
  ['04-25', ['Liberazione', 'Liberazione']], ['05-01', ['Festa del lavoro', '1° maggio']],
  ['06-02', ['Festa della Repubblica', 'Repubblica']], ['08-15', ['Ferragosto', 'Ferragosto']],
  ['11-01', ['Ognissanti', 'Ognissanti']], ['12-08', ['Immacolata', 'Immacolata']],
  ['12-25', ['Natale', 'Natale']], ['12-26', ['Santo Stefano', 'S. Stefano']]
]);
// Il 21 novembre figura nell'elenco FESTE del foglio CALCOLI dell'Excel.
const TERRITORIAL = new Map([['11-21', 'Madonna della Salute (Venezia)']]);
export function holiday(date) {
  if (!validDate(date)) return null;
  const year = Number(date.slice(0, 4));
  const fixed = NATIONAL.get(date.slice(5));
  if (fixed) return { type: 'national', name: fixed[0], shortName: fixed[1] };
  // Legge 151/2025: il 4 ottobre è festa nazionale dal 2026.
  if (year >= 2026 && date.slice(5) === '10-04') return { type: 'national', name: 'San Francesco d’Assisi', shortName: 'S. Francesco' };
  if (date === addDays(easter(year), 1)) return { type: 'national', name: 'Lunedì dell’Angelo', shortName: 'Pasquetta' };
  const local = TERRITORIAL.get(date.slice(5));
  return local ? { type: 'territorial', name: local, shortName: 'Salute' } : null;
}
export function isSunday(date) {
  return validDate(date) && new Date(`${date}T12:00:00Z`).getUTCDay() === 0;
}
export function isFestive(date) {
  return holiday(date) !== null;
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
    overtime_gross: 0, shortfall: 0, sunday: 0, sunday_night: 0, sunday_overtime: 0,
    festive: 0, festive_night: 0, festive_overtime: 0 };
  const start = minutes(shift.start_time), end = minutes(shift.end_time);
  const finish = end <= start ? end + 1440 : end;
  // Excel: F=max(ore-6,5;0), Q=max(6,5-ore;0) per le giornate lavorate.
  // La sua Q non addebita una giornata di durata zero.
  const overtimeGross = Math.max(0, shift.paid_minutes - regularMinutes);
  const shortfall = shift.paid_minutes > 0 ? Math.max(0, regularMinutes - shift.paid_minutes) : 0;
  const total = { worked: shift.paid_minutes, night: 0, compensatory: 0,
    overtime: overtimeGross - shortfall, overtime_gross: overtimeGross, shortfall,
    sunday: 0, sunday_night: 0, sunday_overtime: 0,
    festive: 0, festive_night: 0, festive_overtime: 0 };
  let rawFestiveOvertime = 0, rawSundayOvertime = 0;
  for (let point = start; point < finish; point++) {
    const day = point >= 1440 ? addDays(shift.shift_date, 1) : shift.shift_date;
    const clock = point % 1440;
    const night = clock < 300 || clock >= 1320;
    const festive = isFestive(day);
    const sunday = isSunday(day);
    const overtime = point - start >= regularMinutes;
    if (night) total.night++;
    if (sunday) total.sunday++;
    if (night && sunday) total.sunday_night++;
    if (overtime && sunday) rawSundayOvertime++;
    if (festive) total.festive++;
    if (night && festive) total.festive_night++;
    if (overtime && festive) rawFestiveOvertime++;
  }
  // Le ore pagate possono essere inferiori alla presenza: non attribuiamo più
  // minuti retribuiti di quanti risultino dal prospetto.
  // Excel G conteggia il notturno dall'intervallo orario; non sottrae una
  // pausa priva di collocazione, neppure quando il prospetto riduce il totale.
  total.sunday = Math.min(total.sunday, total.worked);
  total.festive = Math.min(total.festive, total.worked);
  total.sunday_night = Math.min(total.sunday_night, total.night, total.sunday);
  total.sunday_overtime = Math.min(rawSundayOvertime, total.overtime_gross, total.sunday);
  total.festive_night = Math.min(total.festive_night, total.night, total.festive);
  total.festive_overtime = Math.min(rawFestiveOvertime, total.overtime_gross, total.festive);
  return total;
}
export function sumTotals(shifts, regularMinutes = 390) {
  const result = { worked: 0, night: 0, overtime: 0, overtime_gross: 0, shortfall: 0,
    compensatory: 0, sunday: 0, sunday_night: 0, sunday_overtime: 0,
    festive: 0, festive_night: 0, festive_overtime: 0 };
  const daily = new Map();
  for (const shift of shifts) {
    const row = shiftTotals(shift, regularMinutes);
    for (const [key, value] of Object.entries(row)) {
      if (!['overtime', 'overtime_gross', 'shortfall', 'sunday_overtime', 'festive_overtime'].includes(key)) result[key] += value;
    }
    if (!shift.kind || shift.kind === 'work') {
      const items = daily.get(shift.shift_date) || [];
      items.push(shift);
      daily.set(shift.shift_date, items);
    }
  }
  // L'Excel ha una riga per data: più intervalli salvati nello stesso giorno
  // condividono un'unica soglia ordinaria, mai una soglia per ciascun turno.
  for (const dayShifts of daily.values()) {
    const paid = dayShifts.reduce((sum, shift) => sum + shift.paid_minutes, 0);
    result.overtime_gross += Math.max(0, paid - regularMinutes);
    if (paid > 0) result.shortfall += Math.max(0, regularMinutes - paid);
    let credited = 0;
    for (const shift of dayShifts.sort((a, b) => minutes(a.start_time) - minutes(b.start_time))) {
      const start = minutes(shift.start_time);
      // Senza l'ora della pausa, i minuti retribuiti vengono attribuiti
      // dall'inizio del turno. Il totale giornaliero resta quello del CSV.
      for (let offset = 0; offset < shift.paid_minutes; offset++) {
        if (credited++ < regularMinutes) continue;
        const day = start + offset >= 1440 ? addDays(shift.shift_date, 1) : shift.shift_date;
        if (isSunday(day)) result.sunday_overtime++;
        if (isFestive(day)) result.festive_overtime++;
      }
    }
  }
  // Nel foglio E45 divide lo straordinario festivo dal feriale e T14 lo
  // riaggiunge: il saldo complessivo è SUM(F)-SUM(Q). Il riposo compensativo
  // sottrae 6h30 come richiesto dall'utente.
  result.overtime = result.overtime_gross - result.shortfall - result.compensatory;
  return result;
}
