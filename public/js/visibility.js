let lastLoad = 0;
let inflight = null;
const fmt = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
const safeTime = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? fmt.format(d) : '—'; };
const paint = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };

export async function loadVisibility(force = false) {
  if (!force && Date.now() - lastLoad < 60_000) return;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetch('/api/visibility', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      lastLoad = Date.now();
      const list = document.getElementById('visibility-list');
      if (!list) return;
      list.replaceChildren();
      if (!data.enabled) {
        paint('home-visibility', 'In attesa di autorizzazione');
        paint('visibility-status', 'Fonte vePORTO non ancora abilitata: verifica delle condizioni d’uso in corso.');
        return;
      }
      const entries = Array.isArray(data.stazioni) ? data.stazioni : [];
      const fresh = entries.filter(s => !s.stale);
      paint('home-visibility', fresh.length ? `${fresh.length} stazioni aggiornate` : 'Dati non aggiornati');
      paint('visibility-status', data.available
        ? `${fresh.length} stazioni aggiornate su ${entries.length} · lettura server ${safeTime(data.updatedAt)}`
        : 'Fonte non disponibile: eventuali misure precedenti sono contrassegnate come non aggiornate.');
      for (const entry of entries) {
        const item = document.createElement('li');
        item.className = 'visibility-item';
        const heading = document.createElement('strong');
        heading.textContent = entry.nome;
        const value = document.createElement('span');
        value.className = 'visibility-value';
        value.textContent = Number.isFinite(entry.visibilita) ? entry.visibilita.toLocaleString('it-IT') + ' m' : '—';
        const time = document.createElement('small');
        time.textContent = `Misura ${safeTime(entry.ultimoDato)} · ${entry.stale ? 'NON AGGIORNATA' : 'aggiornata'}`;
        if (entry.stale) item.dataset.stale = 'true';
        item.append(heading, value, time);
        list.append(item);
      }
      if (!entries.length) {
        const empty = document.createElement('li');
        empty.textContent = 'Nessuna misura disponibile';
        list.append(empty);
      }
    } catch {
      paint('home-visibility', 'Fonte non disponibile');
      paint('visibility-status', 'Impossibile recuperare la visibilità. Riprova più tardi.');
    }
  })().finally(() => { inflight = null; });
  return inflight;
}
