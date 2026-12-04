// Deterrenza visiva: il client autorizzato può comunque alterare il rendering.
// Il codice visuale è un fingerprint confrontabile, non una prova forense.
export async function fingerprint(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

export function paintWatermark(ctx, width, height, identity, bytes, dark = false) {
  ctx.save();
  ctx.fillStyle = dark ? '#92bce8' : '#315d87';
  ctx.globalAlpha = 0.13;
  ctx.font = '11px system-ui, sans-serif';
  // Bande sfalsate ripetute anche su schede lunghe: un ritaglio può mantenere
  // un'identità leggibile. Nessuna animazione continua o richieste periodiche.
  const labels = [`${identity.nome} ${identity.cognome} · ${identity.matricola || ''}`, identity.email, `${identity.code} · ${identity.issued}`];
  let tile = 0;
  for (let y = 36, row = 0; y < height + 45; y += 32, row++) {
    for (let x = -100 + (row % 2) * 35; x < width; x += 120) {
      const seed = bytes[tile++ % bytes.length];
      ctx.save(); ctx.translate(x + seed % 13 - 6, y + seed % 7 - 3);
      ctx.rotate(-0.22 + (seed % 9 - 4) * .018);
      ctx.globalAlpha = .10 + (seed % 5) * .014;
      ctx.font = `${10 + seed % 3}px system-ui, sans-serif`;
      labels.forEach((label, i) => ctx.fillText(label, 0, i * 13, 255));
      ctx.restore();
    }
  }
  ctx.globalAlpha = 0.09;
  ctx.font = '600 15px system-ui, sans-serif';
  for (let y = -35; y < height + 80; y += 55) for (let x = -90; x < width; x += 140) {
    const seed = bytes[(Math.abs(x+y) | 0) % bytes.length];
    ctx.save(); ctx.translate(x, y); ctx.rotate(0.28 + seed % 8 * .022);
    ctx.fillText(`${identity.matricola || ''} · ${identity.nome} ${identity.cognome}`, 0, 0, 270); ctx.restore();
  }
  // Ogni tessera 80x48 ripete 64 bit con doppietti sinistra/destra.
  // La geometria è pubblica; JPEG, ridimensionamento e AI possono distruggerla.
  ctx.globalAlpha = 0.20;
  for (let oy = 4; oy < height; oy += 48) for (let ox = 4; ox < width; ox += 80) {
    for (let bit = 0; bit < 64; bit++) {
      const one = (bytes[bit >> 3] >> (7 - (bit & 7))) & 1;
      const x = ox + (bit % 16) * 5, y = oy + Math.floor(bit / 16) * 5;
      ctx.fillRect(x + (one ? 2 : 0), y, 1, 2);
    }
  }
  // Riferimento leggibile riservato in alto, oltre ai livelli incrociati.
  // Non lo chiamiamo prova forense: anche questo può essere ritoccato.
  ctx.globalAlpha = .96; ctx.fillStyle = dark ? '#121a28' : '#ffffff';
  ctx.fillRect(0,0,width,26); ctx.fillRect(0,height-26,width,26);
  ctx.globalAlpha = 1; ctx.fillStyle = dark ? '#c7dcf5' : '#244563';
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText(`ALI Utility · Mat. ${identity.matricola || '—'} · ${identity.code.slice(0, 12)}`, 8, 17, width - 16);
  ctx.fillText(`ALI Utility · Mat. ${identity.matricola || '—'} · ${identity.code.slice(0, 12)}`, 8, height-9, width-16);
  ctx.restore();
}

// Confronta bit già estratti da una tessera allineata con un token candidato.
// Non identifica automaticamente un utente da un'immagine sconosciuta.
export async function compareFingerprint(extractedBits, token) {
  if (extractedBits.length !== 64) throw new Error('Servono 64 bit allineati.');
  const bytes = await fingerprint(token);
  return extractedBits.reduce((n, bit, i) => n + Number(bit === ((bytes[i >> 3] >> (7 - (i & 7))) & 1)), 0) / 64;
}

// Per futuri allegati: restituisce una composizione, senza modificare la fonte.
// Prima di attivare allegati veri serve anche una derivata firmata sul server:
// non fornire mai al client l'originale se si vuole distribuirlo già marcato.
export async function composeReportImage(source, identity) {
  const bitmap = await createImageBitmap(source);
  try {
    if (bitmap.width * bitmap.height > 16_000_000) throw new Error('Immagine troppo grande.');
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0);
    paintWatermark(ctx, canvas.width, canvas.height, identity, await fingerprint(identity.token));
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Composizione non riuscita.')), 'image/jpeg', 0.88));
  } finally { bitmap.close(); }
}

let stopCurrent = null, generation = 0;
export async function activateReportWatermarks(roots) {
  deactivateReportWatermarks();
  const version = generation;
  const response = await fetch('/api/chat/watermark', { cache: 'no-store' });
  if (!response.ok) throw new Error('Identità della filigrana non disponibile.');
  const identity = await response.json(), bytes = await fingerprint(identity.token);
  if (version !== generation) return;
  const cards = new Map(); let frame = 0, stopped = false;
  const draw = () => {
    frame = 0; if (stopped) return;
    for (const root of roots) for (const card of root.querySelectorAll('.discussion-history')) {
      let canvas = cards.get(card);
      if (!canvas) {
        canvas = document.createElement('canvas'); canvas.className = 'report-watermark'; canvas.setAttribute('aria-hidden', 'true');
        cards.set(card, canvas); resize.observe(card);
      }
      if (canvas.parentNode !== card) card.append(canvas);
      if (canvas.className !== 'report-watermark') canvas.className = 'report-watermark';
      if (canvas.hasAttribute('style')) canvas.removeAttribute('style');
      if (canvas.hidden) canvas.hidden = false;
      const w = card.clientWidth, h = card.clientHeight;
      const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3_000_000 / Math.max(1,w*h)));
      if (!w || !h) continue;
      canvas.width = Math.ceil(w * ratio); canvas.height = Math.ceil(h * ratio);
      const ctx = canvas.getContext('2d'); ctx.scale(ratio, ratio);
      paintWatermark(ctx, w, h, identity, bytes, document.documentElement.dataset.theme === 'dark');
    }
    for (const [card, canvas] of cards) if (!card.isConnected) { resize.unobserve(card); canvas.remove(); cards.delete(card); }
  };
  const schedule = () => { if (!frame && !stopped) frame = requestAnimationFrame(draw); };
  const resize = new ResizeObserver(schedule);
  const observer = new MutationObserver(records => {
    // Ignora le modifiche prodotte dal ridisegno per evitare cicli.
    if (records.length) schedule();
  });
  for (const root of roots) { root.classList.add('reports-protected'); observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] }); }
  const theme = new MutationObserver(schedule); theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const editable = target => target instanceof Element && target.closest('input,textarea,[contenteditable="true"]');
  const prevent = event => { if (!editable(event.target)) event.preventDefault(); };
  for (const root of roots) for (const type of ['copy','cut','contextmenu','selectstart','dragstart']) root.addEventListener(type, prevent);
  stopCurrent = () => {
    stopped = true; observer.disconnect(); theme.disconnect(); resize.disconnect(); cancelAnimationFrame(frame);
    for (const root of roots) { root.classList.remove('reports-protected'); for (const type of ['copy','cut','contextmenu','selectstart','dragstart']) root.removeEventListener(type, prevent); }
    for (const canvas of cards.values()) canvas.remove(); cards.clear();
  };
  schedule();
}
export function deactivateReportWatermarks() { generation++; stopCurrent?.(); stopCurrent = null; }
