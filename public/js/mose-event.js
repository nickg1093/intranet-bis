// L'Autorità pubblica data e ora locali di Venezia, talvolta con AM/PM.
export const MOSE_REFERENCE_CM = 110;

const veniceParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

export function moseEventTime(event) {
  const date = String(event?.data || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const time = String(event?.orario || '').trim().match(/^(\d{1,2}):([0-5]\d)(?:\s*(AM|PM))?$/i);
  if (!date || !time) return null;
  const [, , , yearText] = date;
  const year = Number(yearText), month = Number(date[2]), day = Number(date[1]);
  let hour = Number(time[1]);
  if (time[3]) {
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (time[3].toUpperCase() === 'PM' ? 12 : 0);
  } else if (hour > 23) return null;
  const minute = Number(time[2]);
  const wallTime = Date.UTC(year, month - 1, day, hour, minute);
  const validDate = new Date(Date.UTC(year, month - 1, day));
  if (validDate.getUTCFullYear() !== year || validDate.getUTCMonth() + 1 !== month || validDate.getUTCDate() !== day) return null;

  // Prova entrambi gli offset italiani e verifica il calendario locale: così
  // l'orario resta corretto anche sui dispositivi fuori dal fuso di Venezia.
  for (const offsetHours of [2, 1]) {
    const candidate = wallTime - offsetHours * 3_600_000;
    const parts = Object.fromEntries(veniceParts.formatToParts(new Date(candidate)).map(part => [part.type, part.value]));
    if (+parts.year === year && +parts.month === month && +parts.day === day && +parts.hour === hour && +parts.minute === minute) return candidate;
  }
  return null;
}
