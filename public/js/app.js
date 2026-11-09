document.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  const btnTheme = document.getElementById('btn-theme');
  try {
    const savedTheme = localStorage.getItem('intranet.theme');
    if (savedTheme === 'light' || savedTheme === 'dark') document.documentElement.setAttribute('data-theme', savedTheme);
  } catch { /* Memoria browser non disponibile: si usa il tema iniziale. */ }
  btnTheme.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('intranet.theme', next); } catch { /* Preferenza solo temporanea. */ }
  });

  loadTide();
  loadBoats();
  loadGTFS();
  loadUser();
  loadNotifications();
  setInterval(loadNotifications, 60000);

  const modalBoat = document.getElementById('modal-boat');
  const modalNewReport = document.getElementById('modal-new-report');
  const modalProfile = document.getElementById('modal-profile');
  const modalNotifications = document.getElementById('modal-notifications');

  document.querySelectorAll('.modal-close, .modal-close-rep, .modal-close-prof, .modal-close-notifications').forEach(btn => {
    btn.addEventListener('click', () => {
      modalBoat.hidden = true;
      modalNewReport.hidden = true;
      modalProfile.hidden = true;
      modalNotifications.hidden = true;
    });
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login.html';
  });

  document.getElementById('btn-profile').addEventListener('click', () => {
    modalProfile.hidden = false;
  });

  document.getElementById('btn-notifications').addEventListener('click', () => {
    modalNotifications.hidden = false;
    loadNotifications();
  });

  document.getElementById('btn-read-all').addEventListener('click', async () => {
    await fetch('/api/notifications/read-all', { method: 'POST' });
    loadNotifications();
  });
});

let currentBoatId = null;
let favoriteBoatIds = new Set();
let gtfsDepartures = [];
let gtfsRoutes = new Map();

// Escapa i valori provenienti dal database/API prima di inserirli in markup.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

async function loadTide() {
  try {
    const res = await fetch('/api/tide');
    const tide = await res.json();

    if (!tide.available) {
      document.getElementById('tide-curr').textContent = 'Non disponibile';
      document.getElementById('tide-max').textContent = 'Non disponibile';
      document.getElementById('tide-updated').textContent = 'Fonte marea non raggiungibile';
      document.getElementById('tide-chart-svg').replaceChildren();
      return;
    }

    document.getElementById('tide-curr').textContent = tide.livello_attuale + ' cm';
    document.getElementById('tide-max').textContent = tide.forecast_available ? tide.max_previsione_18h + ' cm' : 'Previsione assente';
    document.getElementById('tide-updated').textContent = 'Agg. ' + new Date(tide.updated_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});

    renderTideSVG(tide.punti);
  } catch (e) {
    console.error('Errore marea:', e);
  }
}

function renderTideSVG(punti) {
  const svg = document.getElementById('tide-chart-svg');
  if (!punti || punti.length < 2) return;

  const width = 600;
  const height = 160;
  const padding = 20;

  const minVal = Math.min(...punti.map(p => p.valore), 0);
  const maxVal = Math.max(...punti.map(p => p.valore), 120);

  const getX = (i) => padding + (i / (punti.length - 1)) * (width - 2 * padding);
  const getY = (val) => height - padding - ((val - minVal) / (maxVal - minVal)) * (height - 2 * padding);

  let pathD = `M ${getX(0)} ${getY(punti[0].valore)}`;
  for (let i = 1; i < punti.length; i++) {
    pathD += ` L ${getX(i)} ${getY(punti[i].valore)}`;
  }

  svg.innerHTML = `
    <line x1="${padding}" y1="${getY(0)}" x2="${width - padding}" y2="${getY(0)}" stroke="var(--line-strong)" stroke-dasharray="4" />
    <path d="${pathD}" fill="none" stroke="var(--accent)" stroke-width="3" />
  `;
}

async function loadBoats() {
  try {
    const res = await fetch('/api/boats');
    const boats = await res.json();
    const favoritesResponse = await fetch('/api/favorites');
    const favorites = favoritesResponse.ok ? await favoritesResponse.json() : [];
    favoriteBoatIds = new Set(favorites.map(item => Number(item.boat_id)));
    const container = document.getElementById('boats-list');
    container.innerHTML = '';

    boats.sort((a, b) => Number(favoriteBoatIds.has(b.id)) - Number(favoriteBoatIds.has(a.id)) || a.nome.localeCompare(b.nome, 'it'));
    boats.forEach(b => {
      const okT = b.transito_attuale?.tronchetto;
      const okS = b.transito_attuale?.scomenzera;
      const unknown = okT == null || okS == null;
      const statusClass = !unknown && okT && okS ? 'ok' : 'warn';
      const statusText = unknown ? 'Marea non disponibile' : (okT && okS) ? 'Transito consentito' : 'Verificare soglie';

      const card = document.createElement('div');
      card.className = 'boat-card';
      const isFavorite = favoriteBoatIds.has(b.id);
      card.innerHTML = `
        <div class="boat-card-top">
          <div class="boat-title">
            <span>${escapeHtml(b.nome)}</span>
            <span class="badge-status ${statusClass}">${statusText}</span>
          </div>
          <button class="boat-favorite" type="button" aria-pressed="${isFavorite}" aria-label="${isFavorite ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}">
            <svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg><span>${isFavorite ? 'Preferita' : 'Preferiti'}</span>
          </button>
        </div>
        <div class="muted">Targa: ${escapeHtml(b.targa)} | Capienza: ${escapeHtml(b.portata_passeggeri)} pax</div>
        <div class="muted" style="margin-top: 4px;">Soglia Tronchetto: ${escapeHtml(b.soglia_tronchetto)}cm</div>
      `;
      card.addEventListener('click', () => openBoatDetails(b.id));
      const favoriteButton = card.querySelector('.boat-favorite');
      favoriteButton.addEventListener('click', async event => {
        event.stopPropagation();
        const wasFavorite = favoriteBoatIds.has(b.id);
        const response = await fetch(`/api/favorites/${b.id}`, { method: wasFavorite ? 'DELETE' : 'PUT' });
        if (!response.ok) return;
        if (wasFavorite) favoriteBoatIds.delete(b.id); else favoriteBoatIds.add(b.id);
        const nowFavorite = favoriteBoatIds.has(b.id);
        favoriteButton.setAttribute('aria-pressed', String(nowFavorite));
        favoriteButton.setAttribute('aria-label', nowFavorite ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti');
        favoriteButton.querySelector('span').textContent = nowFavorite ? 'Preferita' : 'Preferiti';
        container.prepend(card);
      });
      container.appendChild(card);
    });
  } catch (e) {
    console.error('Errore imbarcazioni:', e);
  }
}

async function openBoatDetails(boatId) {
  currentBoatId = boatId;
  const res = await fetch('/api/boats/' + boatId);
  const { boat, tide } = await res.json();

  document.getElementById('mb-title').textContent = boat.nome + ' (' + boat.targa + ')';
  document.getElementById('mb-specs').innerHTML = `
    <p><strong>Portata Passeggeri:</strong> ${escapeHtml(boat.portata_passeggeri)} persone</p>
    <p><strong>Soglia Marea Tronchetto:</strong> ${escapeHtml(boat.soglia_tronchetto)} cm</p>
    <p><strong>Soglia Marea Scomenzera:</strong> ${escapeHtml(boat.soglia_scomenzera)} cm</p>
    <p><strong>Stato Transito Attuale:</strong> ${!tide.available ? 'Non determinabile: marea non disponibile' : tide.livello_attuale <= boat.soglia_tronchetto ? 'Consentito a Tronchetto' : 'Non consentito a Tronchetto'}</p>
    <p><strong>Previsione 18 ore:</strong> ${!tide.forecast_available ? 'Non disponibile' : tide.max_previsione_18h <= boat.soglia_tronchetto ? 'Soglia Tronchetto rispettata' : 'Superamento soglia Tronchetto previsto'}</p>
  `;

  await loadReports(boatId);
  document.getElementById('modal-boat').hidden = false;
}

async function loadReports(boatId) {
  const res = await fetch('/api/reports/boat/' + boatId);
  const reports = await res.json();

  const container = document.getElementById('reports-list');
  container.innerHTML = '';

  if (reports.length === 0) {
    container.innerHTML = '<p class="muted">Nessuna segnalazione registrata per questa imbarcazione.</p>';
    return;
  }

  reports.forEach(r => {
    const item = document.createElement('div');
    item.className = 'report-item';
    item.innerHTML = `
      <div class="report-head">
        <span class="report-code">${escapeHtml(r.code)}</span>
        <span class="badge-status ${r.stato === 'APERT' ? 'warn' : 'ok'}">${r.stato === 'APERT' ? 'APERTA' : 'RISOLTA'}</span>
      </div>
      <div><strong>Ambito:</strong> ${escapeHtml(r.ambitos)} - <strong>${escapeHtml(r.descrizione_std)}</strong></div>
      ${r.dettaglio ? `<div class="muted" style="margin-top:4px;">"${escapeHtml(r.dettaglio)}"</div>` : ''}
      <div class="muted" style="margin-top:6px;">Segnalato da: ${escapeHtml(r.autore_nome)} (${escapeHtml(r.autore_matricola)}) il ${new Date(r.created_at).toLocaleString()}</div>
      
      <div class="report-updates">
        ${(r.updates || []).map(u => `
          <div class="update-item">
          <strong>${escapeHtml(u.azione)}:</strong> ${escapeHtml(u.commento)} <span class="muted">(${escapeHtml(u.autore_nome)} - ${new Date(u.created_at).toLocaleTimeString()})</span>
          </div>
        `).join('')}
      </div>

      <div style="margin-top:10px; display:flex; gap:8px;">
        <button class="btn btn-secondary btn-sm" onclick="updateReportStatus(${r.id}, 'CONFERMA_PRESENTE')">Problema ancora presente</button>
        <button class="btn btn-primary btn-sm" onclick="updateReportStatus(${r.id}, 'MARCA_RISOLTO')">Marca come risolto</button>
        <button class="btn btn-secondary btn-sm" onclick="updateReportStatus(${r.id}, 'COMMENTO')">Commenta</button>
      </div>
    `;
    container.appendChild(item);
  });
}

document.getElementById('btn-new-report').addEventListener('click', async () => {
  const res = await fetch('/api/reports/standard-options');
  const options = await res.json();

  const selAmbito = document.getElementById('rep-ambito');
  const selAnomalia = document.getElementById('rep-anomalia');

  selAmbito.innerHTML = '<option value="">-- Seleziona Ambito --</option>';
  Object.keys(options).forEach(a => {
    selAmbito.innerHTML += `<option value="${a}">${a}</option>`;
  });

  selAmbito.onchange = () => {
    const selected = selAmbito.value;
    if (!selected) { selAnomalia.disabled = true; return; }
    selAnomalia.disabled = false;
    selAnomalia.innerHTML = '<option value="">-- Seleziona Anomalia --</option>';
    options[selected].forEach(anom => {
      selAnomalia.innerHTML += `<option value="${anom}">${anom}</option>`;
    });
  };

  document.getElementById('rep-boat-id').value = currentBoatId;
  document.getElementById('modal-new-report').hidden = false;
});

document.getElementById('form-create-report').addEventListener('submit', async (e) => {
  e.preventDefault();
  const boat_id = document.getElementById('rep-boat-id').value;
  const ambito = document.getElementById('rep-ambito').value;
  const descrizione_std = document.getElementById('rep-anomalia').value;
  const dettaglio = document.getElementById('rep-dettaglio').value;

  await fetch('/api/reports/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boat_id, ambito, descrizione_std, dettaglio })
  });

  document.getElementById('modal-new-report').hidden = true;
  await loadReports(boat_id);
});

window.updateReportStatus = async function(report_id, azione) {
  const promptText = azione === 'MARCA_RISOLTO' ? 'Inserisci una nota sulla risoluzione:'
    : azione === 'CONFERMA_PRESENTE' ? 'Confermi che il problema è ancora presente? Aggiungi nota:'
      : 'Scrivi un commento sulla segnalazione:';
  const commento = prompt(promptText);
  if (commento === null) return;
  if (azione === 'COMMENTO' && !commento.trim()) return;

  await fetch('/api/reports/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ report_id, azione, commento })
  });

  await loadReports(currentBoatId);
};

async function loadGTFS() {
  const res = await fetch('/api/gtfs/departures');
  const data = await res.json();
  const container = document.getElementById('gtfs-list');
  const status = document.getElementById('gtfs-status');
  if (!data.available) {
    status.textContent = data.message || 'Orari non disponibili per la data selezionata.';
    container.textContent = data.validFrom ? `Feed valido dal ${data.validFrom} al ${data.validThrough}.` : '';
    return;
  }
  gtfsDepartures = data.departures;
  gtfsRoutes = new Map(data.routes.map(route => [route.id, route]));
  const lineFilter = document.getElementById('gtfs-line-filter');
  lineFilter.innerHTML = '<option value="">Tutte le linee</option>' + data.routes.map(route =>
    `<option value="${escapeHtml(route.id)}">${escapeHtml(route.shortName)} · ${escapeHtml(route.longName)}</option>`
  ).join('');
  status.textContent = `Orari statici ${escapeHtml(data.serviceDate)} · GTFS ${escapeHtml(data.feedVersion || '')}. Al capolinea è indicato l'arrivo; gli orari oltre le 24:00 appartengono al giorno di servizio.`;
  renderGTFS();
}

function renderGTFS() {
  const container = document.getElementById('gtfs-list');
  const line = document.getElementById('gtfs-line-filter').value;
  const query = document.getElementById('gtfs-stop-filter').value.trim().toLocaleLowerCase('it');
  const rows = gtfsDepartures.filter(row => {
    const route = gtfsRoutes.get(row.routeId);
    return (!line || row.routeId === line) && (!query || `${row.stopName} ${row.headsign} ${route?.shortName || ''}`.toLocaleLowerCase('it').includes(query));
  });
  if (!rows.length) {
    container.textContent = 'Nessun orario trovato per i filtri scelti.';
    return;
  }
  let html = `
    <table class="gtfs-table">
      <thead>
        <tr><th>Linea</th><th>Fermata</th><th>Orario</th><th>Direzione</th><th>Tipo</th></tr>
      </thead>
      <tbody>
  `;
  rows.forEach(row => {
    const route = gtfsRoutes.get(row.routeId);
    html += `<tr><td><strong>${escapeHtml(route?.shortName || row.routeId)}</strong></td><td>${escapeHtml(row.stopName)}</td><td>${escapeHtml(row.time)}</td><td>${escapeHtml(row.headsign)}</td><td>${row.timeType === 'arrivo' ? 'Arrivo capolinea' : 'Partenza'}</td></tr>`;
  });
  html += '</tbody></table>';
  container.innerHTML = html;
}

document.getElementById('gtfs-line-filter').addEventListener('change', renderGTFS);
document.getElementById('gtfs-stop-filter').addEventListener('input', renderGTFS);

async function loadUser() {
  const res = await fetch('/api/auth/me');
  const u = await res.json();
  document.getElementById('prof-mat').textContent = u.matricola;
  document.getElementById('prof-nome').textContent = u.nome;
  document.getElementById('prof-cog').textContent = u.cognome;
}

async function loadNotifications() {
  try {
    const response = await fetch('/api/notifications', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    const badge = document.getElementById('notification-count');
    badge.hidden = !data.unread;
    badge.textContent = data.unread > 99 ? '99+' : String(data.unread || '');
    const list = document.getElementById('notifications-list');
    if (!data.items.length) {
      list.textContent = 'Non hai notifiche.';
      return;
    }
    list.innerHTML = data.items.map(item => {
      const isoDate = String(item.created_at).replace(' ', 'T') + 'Z';
      const date = new Date(isoDate);
      const label = Number.isNaN(date.getTime()) ? item.created_at : date.toLocaleString('it-IT');
      return `<button class="notification-item ${item.read_at ? '' : 'unread'}" type="button" data-notification-id="${escapeHtml(item.id)}" aria-label="${item.read_at ? 'Notifica letta' : 'Notifica non letta'}: ${escapeHtml(item.title)}">
        <strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.body)}</span><time>${escapeHtml(label)}</time>
      </button>`;
    }).join('');
    list.querySelectorAll('[data-notification-id]').forEach(button => {
      button.addEventListener('click', async () => {
        await fetch(`/api/notifications/${button.dataset.notificationId}/read`, { method: 'POST' });
        loadNotifications();
      });
    });
  } catch (error) {
    console.error('Errore caricamento notifiche:', error);
  }
}

document.getElementById('btn-req-otp-prof').addEventListener('click', async () => {
  await fetch('/api/auth/request-update-otp', { method: 'POST' });
  document.getElementById('otp-sec-wrap').hidden = false;
  alert('Codice OTP di sicurezza inviato via mail.');
});

document.getElementById('form-update-profile').addEventListener('submit', async (e) => {
  e.preventDefault();
  const newEmail = document.getElementById('prof-email').value;
  const newPassword = document.getElementById('prof-pass').value;
  const otp = document.getElementById('prof-otp').value;

  const res = await fetch('/api/auth/update-profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ otp, newEmail, newPassword })
  });

  if (res.ok) {
    alert('Profilo aggiornato con successo.');
    document.getElementById('modal-profile').hidden = true;
  } else {
    alert('Errore aggiornamento profilo. Verificare OTP.');
  }
});
