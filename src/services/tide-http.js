/** Bounded official-source cache: one request per feed, conditional HTTP,
 * at most two hosts per attempt, exponential cooldown after failures.
 * Validators are reapplied on 304: HTTP freshness never means sensor freshness.
 */
import { cpsmGate } from './cpsm-access.js';
export function createTideHttp({ fetchImpl = (...args) => fetch(...args), now = Date.now, readBody, gate = cpsmGate } = {}) {
  const states = new Map();
  return function read(url, validate) {
    let state = states.get(url);
    if (!state) states.set(url, state = { failures:0, nextAt:0, hosts:new Map() });
    if (state.pending) return state.pending.then(validate);
    if (now() < state.nextAt) return Promise.reject(Object.assign(new Error('Fonte in attesa del prossimo tentativo'),{cooldown:true,retryAt:state.nextAt}));
    state.pending = (async () => {
      let lastError;
      for (const candidate of [url, url.replace('://dati.', '://www.dati.')]) {
        const saved = state.hosts.get(candidate);
        try {
          const headers = { Accept:'application/json', 'User-Agent':'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)', 'Cache-Control':'no-cache' };
          if (saved?.etag) headers['If-None-Match'] = saved.etag;
          if (saved?.modified) headers['If-Modified-Since'] = saved.modified;
          const rows = await gate.run(async check => {
          const response = await check(await fetchImpl(candidate, { headers, signal:AbortSignal.timeout(6_000), redirect:'error' }));
          if (response.status !== 304 && !response.ok) {
            await response.body?.cancel();
            throw new Error(`Centro Maree HTTP ${response.status}`);
          }
          const result = response.status === 304 && saved ? saved.rows : JSON.parse(await readBody(response));
          if(!Array.isArray(result))throw new Error('Formato JSON Centro Maree non valido');
          validate(result);
          state.hosts.set(candidate, { rows:result, etag:response.headers.get('etag') || saved?.etag,
            modified:response.headers.get('last-modified') || saved?.modified });
          return result;
          },0);
          state.failures = 0;
          state.nextAt = 0;
          return rows;
        } catch (error) { lastError = error; if(error.blocked) break; }
      }
      state.failures = Math.min(4, state.failures + 1);
      state.nextAt = Math.max(lastError?.retryAt || 0, now() + Math.min(5 * 60_000, 30_000 * 2 ** (state.failures - 1)));
      throw lastError;
    })().finally(() => { state.pending = null; });
    return state.pending.then(validate);
  };
}
