import {isPendingAssignment} from '../../public/js/shift-assignment.js';
// Conteggio delle durate in minuti interi: evita errori dei numeri decimali.
// Come nel foglio Excel: ore notturne dall'intervallo, ore del prospetto per
// il totale giornaliero, e compensazione mensile delle giornate sotto 6h30.
// Le fasce si sovrappongono: un minuto festivo può anche essere notturno.
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const minutes = value => TIME.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : null;
export const ABSENCE_KINDS = Object.freeze({ rest: 'Riposo', comp_rest: 'Riposo compensativo', vacation: 'Ferie', absence: 'Assenza generica', leave: 'Congedo', sickness: 'Malattia', injury: 'Infortunio', law104: 'Permesso L.104' });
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
  ['01-01', ['Capodanno', '1° gen']], ['01-06', ['Epifania', '6 gen']],
  ['04-25', ['Liberazione', '25 apr']], ['05-01', ['Festa del lavoro', '1° mag']],
  ['06-02', ['Festa della Repubblica', '2 giu']], ['08-15', ['Ferragosto', '15 ago']],
  ['11-01', ['Ognissanti', '1° nov']], ['12-08', ['Immacolata', '8 dic']],
  ['12-25', ['Natale', 'Natale']], ['12-26', ['Santo Stefano', '26 dic']]
]);
// Il 21 novembre figura nell'elenco FESTE del foglio CALCOLI dell'Excel.
const TERRITORIAL = new Map([['11-21', 'Madonna della Salute (Venezia)']]);
export function holiday(date) {
  if (!validDate(date)) return null;
  const year = Number(date.slice(0, 4));
  const fixed = NATIONAL.get(date.slice(5));
  if (fixed) return { type: 'national', name: fixed[0], shortName: fixed[1] };
  // Legge 151/2025: il 4 ottobre è festa nazionale dal 2026.
  if (year >= 2026 && date.slice(5) === '10-04') return { type: 'national', name: 'San Francesco d’Assisi', shortName: '4 ott' };
  if (date === addDays(easter(year), 1)) return { type: 'national', name: 'Lunedì dell’Angelo', shortName: 'Pasq.' };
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
  if(isPendingAssignment(input))return validDate(input.shift_date)&&typeof input.note==='string'&&input.note.length<=500&&input.break_start==null&&input.break_end==null;
  if (input.kind && !['work', 'missed_rest'].includes(input.kind)) return Object.hasOwn(ABSENCE_KINDS, input.kind) && validDate(input.shift_date) &&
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
  if (isPendingAssignment(shift)||shift.kind && !['work', 'missed_rest'].includes(shift.kind)) return { worked: 0, night: 0, night_ferial: 0,
    overtime: shift.kind === 'comp_rest' ? -regularMinutes : 0, compensatory: shift.kind === 'comp_rest' ? regularMinutes : 0,
    overtime_gross: 0, overtime_ferial: shift.kind === 'comp_rest' ? -regularMinutes : 0,
    overtime_festive: 0, shortfall: 0,
    festive_night: 0 };
  const start = minutes(shift.start_time), end = minutes(shift.end_time);
  const finish = end <= start ? end + 1440 : end;
  if (shift.kind === 'missed_rest') return { worked: shift.paid_minutes, night: 0, night_ferial: 0,
    overtime: 0, compensatory: 0, overtime_gross: 0, overtime_ferial: 0,
    overtime_festive: 0, shortfall: 0, festive_night: 0 };
  // Excel: F=max(ore-6,5;0), Q=max(6,5-ore;0) per le giornate lavorate.
  // La sua Q non addebita una giornata di durata zero.
  const overtimeGross = Math.max(0, shift.paid_minutes - regularMinutes);
  const shortfall = shift.paid_minutes > 0 ? Math.max(0, regularMinutes - shift.paid_minutes) : 0;
  // Tutto il turno, anche dopo mezzanotte, appartiene al giorno di servizio.
  const festive = isFestive(shift.shift_date);
  const total = { worked: shift.paid_minutes, night: 0, night_ferial: 0, compensatory: 0,
    overtime: overtimeGross - shortfall, overtime_gross: overtimeGross,
    overtime_ferial: (festive ? 0 : overtimeGross) - shortfall,
    overtime_festive: festive ? overtimeGross : 0, shortfall, festive_night: 0 };
  for (let point = start; point < finish; point++) {
    const clock = point % 1440;
    const night = clock < 300 || clock >= 1320;
    if (night) total.night++;
    if (night && festive) total.festive_night++;
  }
  // Le ore pagate possono essere inferiori alla presenza: non attribuiamo più
  // minuti retribuiti di quanti risultino dal prospetto.
  // Excel G conteggia il notturno dall'intervallo orario; non sottrae una
  // pausa priva di collocazione, neppure quando il prospetto riduce il totale.
  total.festive_night = Math.min(total.festive_night, total.night);
  total.night_ferial = total.night - total.festive_night;
  return total;
}
export function sumTotals(shifts, regularMinutes = 390) {
  const result = { worked: 0, worked_actual: 0, paid_total: 0, night: 0, night_ferial: 0, overtime: 0, overtime_gross: 0, shortfall: 0,
    compensatory: 0, overtime_ferial: 0, overtime_festive: 0, festive_night: 0,
    rests: 0, comp_rests: 0, holiday_not_enjoyed: 0, non_worked_days: 0,
    vacation_days: 0, absence_days: 0, leave_days: 0, sickness_days: 0, injury_days: 0, law104_days: 0,
    missed_rest: 0, missed_rest_days: 0, festive_work: 0, festive_work_days: 0, sunday_work_days: 0, unassigned_days:0 };
  const daily = new Map();
  const days = new Map(), pendingDays=new Set();
  for (const shift of shifts) {
    if(isPendingAssignment(shift)){if(!validateShift(shift))throw new Error('Turno non valido');pendingDays.add(shift.shift_date);continue;}
    const row = shiftTotals(shift, regularMinutes);
    // La durata deriva dagli orari; il totale retribuito usa invece i minuti
    // del prospetto o la riduzione inserita dall'utente. Include il mancato riposo.
    if (!shift.kind || ['work', 'missed_rest'].includes(shift.kind)) {
      const start = minutes(shift.start_time), end = minutes(shift.end_time);
      result.worked_actual += (end <= start ? end + 1440 : end) - start;
      result.paid_total += shift.paid_minutes;
    }
    for (const [key, value] of Object.entries(row)) {
      if (!['overtime', 'overtime_gross', 'shortfall', 'overtime_ferial', 'overtime_festive'].includes(key)) result[key] += value;
    }
    const day = days.get(shift.shift_date) || [];
    day.push(shift);
    days.set(shift.shift_date, day);
    if (shift.kind === 'missed_rest') result.missed_rest += shift.paid_minutes;
    if (!shift.kind || shift.kind === 'work') {
      const items = daily.get(shift.shift_date) || [];
      items.push(shift);
      daily.set(shift.shift_date, items);
    }
  }
  for (const [date, entries] of days) {
    const kinds = new Set(entries.map(entry => entry.kind || 'work'));
    if (kinds.has('rest')) result.rests++;
    if (kinds.has('comp_rest')) result.comp_rests++;
    if (isFestive(date) && entries.some(entry => Object.hasOwn(ABSENCE_KINDS, entry.kind))) result.holiday_not_enjoyed++;
    const absence = ['vacation', 'absence', 'leave', 'sickness', 'injury', 'law104'];
    if (absence.some(kind => kinds.has(kind))) result.non_worked_days++;
    for (const [kind, key] of [['vacation', 'vacation_days'], ['absence', 'absence_days'], ['leave', 'leave_days'], ['sickness', 'sickness_days'], ['injury', 'injury_days'], ['law104', 'law104_days']])
      if (kinds.has(kind)) result[key]++;
    if (kinds.has('missed_rest')) result.missed_rest_days++;
    const work = entries.filter(entry => !entry.kind || entry.kind === 'work');
    const festive = isFestive(date);
    if (!festive && work.some(entry => entry.paid_minutes > 0) && isSunday(date)) result.sunday_work_days++;
    if (work.length && festive) {
      result.festive_work_days++;
      result.festive_work += Math.min(regularMinutes, work.reduce((sum, entry) => sum + entry.paid_minutes, 0));
    }
  }
  // L'Excel ha una riga per data: più intervalli salvati nello stesso giorno
  // condividono un'unica soglia ordinaria, mai una soglia per ciascun turno.
  for (const [serviceDate, dayShifts] of daily) {
    const paid = dayShifts.reduce((sum, shift) => sum + shift.paid_minutes, 0);
    const extra = Math.max(0, paid - regularMinutes);
    result.overtime_gross += extra;
    result[isFestive(serviceDate) ? 'overtime_festive' : 'overtime_ferial'] += extra;
    if (paid > 0) result.shortfall += Math.max(0, regularMinutes - paid);
  }
  // Nel foglio E45 divide lo straordinario festivo dal feriale e T14 lo
  // riaggiunge: il saldo complessivo è SUM(F)-SUM(Q). Il riposo compensativo
  // sottrae 6h30 come richiesto dall'utente.
  result.overtime_ferial -= result.shortfall + result.compensatory;
  result.overtime = result.overtime_ferial + result.overtime_festive;
  result.unassigned_days=pendingDays.size;
  return result;
}
