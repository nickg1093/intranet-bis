// Contatore leggero delle risposte inviate ai client, senza IP o dati personali.
// Non sostituisce i contatori Render: esclude chiamate in uscita e riparte al riavvio.
const startedAt = new Date().toISOString();
let month = startedAt.slice(0, 7), bytes = 0, requests = 0, unknownLength = 0;
const sections = new Map();
const sectionFor = pathname => pathname.startsWith('/api/')
  ? `/api/${pathname.split('/')[2]}` : pathname.startsWith('/vendor/') ? '/vendor'
    : pathname.startsWith('/icons/') ? '/icons' : pathname.startsWith('/js/') ? '/js'
      : pathname.startsWith('/css/') ? '/css' : pathname;

export function trackUsage(req, res, next) {
  res.on('finish', () => {
    const currentMonth = new Date().toISOString().slice(0, 7);
    if (currentMonth !== month) { month = currentMonth; bytes = 0; requests = 0; unknownLength = 0; sections.clear(); }
    const length = Number(res.getHeader('Content-Length'));
    if (!Number.isFinite(length) || length < 0) unknownLength++;
    const counted = Number.isFinite(length) && length > 0 ? length : 0;
    bytes += counted; requests++;
    const section = sectionFor(req.path);
    sections.set(section, (sections.get(section) || 0) + counted);
  });
  next();
}

export function usageSnapshot() {
  return { startedAt, month, responseBytes: bytes, requests, unknownLength,
    sections: [...sections].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, responseBytes]) => ({ name, responseBytes })) };
}
