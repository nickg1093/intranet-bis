// Match the source contracts: lagoon sensors 25 minutes, airport METAR 100.
// HTTP success does not change the original observation time.
export function weatherReadingStale(reading, now = Date.now()) {
  const age=now-Date.parse(reading?.ultimoDato);
  const maximum=String(reading?.nome || '').startsWith('LIPZ')?100*60_000:25*60_000;
  return !reading || Boolean(reading.stale) || !Number.isFinite(age) || age < -5*60_000 || age > maximum;
}

// Keep the HTTP/ETag payload unchanged. Re-evaluate age on every UI refresh,
// including a 304 response, so counts and cards expire at the same instant.
export function withWeatherAge(rows, now = Date.now()) {
  return rows.map(reading => ({...reading, stale:weatherReadingStale(reading,now)}));
}
