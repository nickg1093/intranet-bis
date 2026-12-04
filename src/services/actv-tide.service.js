import { parseTideTime } from './tide-time.js';

export const ACTV_URL = 'https://actv.avmspa.it/it/content/acqua-alta-servizi-di-navigazione-previsti';
const HOUR = 3_600_000;
// Same visible widget and civil-time rules as Venezia TPL. The current level
// has no observation timestamp. History keeps checkedAt as acquisition time,
// with source ACTV and a separate acquisition flag.
export function parseActvTide(html, now = Date.now()) {
  const widget = /<section\b[^>]*id="block-actv-tide-actv-tide"[^>]*>([\s\S]*?)<\/section>/i.exec(html)?.[1];
  if (!widget) throw Error('Riquadro marea ACTV assente');
  const text = widget.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const emission = /effettuata alle ore (\d\d:\d\d) del (\d\d)\/(\d\d)\/(\d{4})\.\s*Valore riferito allo zero mareografico di Punta Salute/i.exec(text);
  if (!emission) throw Error('Emissione o riferimento ACTV assente');
  const [, time, day, month, year] = emission;
  const issueDay = `${year}-${month}-${day}`;
  const issue = +parseTideTime(`${issueDay}T${time}:00`, true);
  if (!issue || issue > now + 300_000 || now - issue > 24 * HOUR) throw Error('Emissione ACTV non recente');
  let date = Date.parse(issueDay), previousTime = null;
  const rows = [...text.matchAll(/\b(\d\d:\d\d)\s+([+-]?\d+(?:[.,]\d+)?)\s*cm\s+(up|down)\b/g)].map(([, hm, cm, direction]) => {
    const at = () => parseTideTime(`${new Date(date).toISOString().slice(0, 10)}T${hm}:00`, true);
    const initial = at();
    if ((previousTime === null && initial && +initial < issue - 12 * HOUR) || (previousTime !== null && hm < previousTime)) date += 24 * HOUR;
    previousTime = hm;
    const ts = at();
    return { DATA_PREVISIONE: new Date(issue).toISOString(), DATA_ESTREMALE: ts?.toISOString(),
      VALORE: Number(cm.replace(',', '.')), TIPO_ESTREMALE: direction === 'up' ? 'max' : 'min', FORECAST_SOURCE: 'actv' };
  });
  const level = /Livello attuale\s+([+-]?\d+(?:[.,]\d+)?)\s*cm/i.exec(text);
  const cm = level ? Number(level[1].replace(',', '.')) : NaN;
  return { rows, level: Math.abs(cm) <= 300 && now - issue <= 6 * HOUR ? Math.round(cm) : null };
}

export function createActvTideReader({ readBody, fetchFn = (...args) => fetch(...args), now = () => Date.now() }) {
  let pending = null, cached = null, nextAt = 0;
  return async function read() {
    if (process.env.ACTV_TIDE_ENABLED === 'false') throw Error('Riserva ACTV disattivata');
    if (pending) return pending;
    if (now() < nextAt) {
      if (cached) return { ...parseActvTide(cached.html, now()), checkedAt: cached.checkedAt };
      throw Error('ACTV in attesa del prossimo tentativo');
    }
    cached = null;
    nextAt = now() + 120_000;
    pending = (async () => {
      const response = await fetchFn(ACTV_URL, { headers: { Accept: 'text/html', 'User-Agent': 'ALI-Utility/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)' }, signal: AbortSignal.timeout(6000), redirect: 'error' });
      if (!response.ok) { await response.body?.cancel(); throw Error('ACTV HTTP ' + response.status); }
      const html = await readBody(response), checkedAt = new Date(now()).toISOString();
      const parsed = parseActvTide(html, now());
      cached = { html, checkedAt };
      return { ...parsed, checkedAt };
    })().finally(() => { pending = null; });
    return pending;
  };
}
