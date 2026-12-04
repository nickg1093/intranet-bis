const rome = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Rome', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' });
export function parseTideTime(value, forecast = false) {
  if (!value) return null;
  const text = String(value).trim().replace(' ', 'T');
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const date = new Date(text);
    return Number.isFinite(+date) ? date : null;
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(text)) return null;
  if (!forecast) {
    const date = new Date(`${text}+01:00`);
    return Number.isFinite(+date) && new Date(+date + 3_600_000).toISOString().slice(0,19) === text ? date : null;
  }
  // Observations use fixed solar time; Italian forecast metadata says
  // "ora corrente". Use Europe/Rome, independently of the server timezone.
  // A nonexistent or ambiguous DST clock hour is rejected without guessing.
  const candidates = [1, 2].map(offset => new Date(`${text}+0${offset}:00`))
    .filter(date => Number.isFinite(+date) && rome.format(date).replace(' ', 'T') === text);
  return candidates.length === 1 ? candidates[0] : null;
}
