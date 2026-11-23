// Guida breve sul contenuto reale dell'interfaccia. Nessun dato personale
// viene salvato nel dispositivo; l'installazione è una scelta dell'utente.
export function initOnboarding() {
  const install = document.getElementById('btn-install');
  const guide = document.getElementById('btn-guide');
  let installPrompt = null;
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const updateInstall = () => { install.hidden = installed(); };
  updateInstall();
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); installPrompt = event; updateInstall();
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; updateInstall(); });
  install.addEventListener('click', async () => {
    if (installPrompt) {
      const prompt = installPrompt; installPrompt = null;
      await prompt.prompt();
      await prompt.userChoice;
      updateInstall();
      return;
    }
    const instructions = /iPad|iPhone|iPod/.test(navigator.userAgent)
      ? 'Su iPhone o iPad, apri Condividi nel browser e scegli “Aggiungi alla schermata Home”.'
      : 'Apri il menu del browser e scegli “Installa app” o “Aggiungi alla schermata Home”.';
    showPanel('Installazione', instructions, false);
  });

  // La guida segue azioni concrete e la navigazione effettivamente presente:
  // nessun passo rimanda più a un pulsante nascosto nel menu account.
  const steps = [
    ['[data-quick-action="boat"]','Trova un’imbarcazione',
      'Tocca “Cerca un’imbarcazione”, scrivi il nome e apri la scheda con dati, soglie e preferiti.'],
    ['[data-open-view="flotta"]','Schede e discussioni',
      'Nella sezione Imbarcazioni trovi le schede. Se autorizzato, apri “Discussione” per leggere o scrivere ai colleghi.'],
    ['[data-quick-action="machine"]','Turni macchina',
      'La voce “Turni macchina” apre direttamente le barche assegnate al servizio. Solo gli amministratori possono modificarle o ripetere quelle di ieri.'],
    ['[data-open-view="turni"]','I miei turni personali',
      'Il calendario dei tuoi turni è distinto dalle assegnazioni delle barche. Da qui inserisci turni, ferie e consulta le ore.'],
    ['[data-open-view="marea"]','Marea',
      'Consulta osservazioni, previsioni e stato MOSE. Le soglie delle barche non sostituiscono le istruzioni aziendali.'],
    ['[data-open-view="visibilita"]','Meteo lagunare',
      'Visibilità, vento e altri sensori. Tocca una scheda per grafico e tabella dello storico.'],
    ['#btn-favorites','Le mie preferite',
      'La stella mostra le barche che hai salvato e ti porta alla loro scheda.'],
    ['#btn-notifications','Notifiche personalizzate',
      'Nella campanella puoi scegliere risposte, discussioni, cambi turni e attivare gli avvisi sul telefono.'],
    ['#btn-account-menu','Menu e impostazioni',
      'Qui trovi profilo, tema, installazione, guida ed uscita: le azioni quotidiane restano in evidenza.']
  ];
  let index = 0;
  const overlay = document.createElement('div');
  overlay.className = 'guide-overlay'; overlay.hidden = true;
  overlay.innerHTML = '<section class="guide-card surface" role="dialog" aria-modal="true" aria-labelledby="guide-title"><div class="guide-head"><span id="guide-progress"></span><button id="guide-close" class="ibtn" type="button" aria-label="Chiudi guida"><svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg></button></div><h2 id="guide-title"></h2><p id="guide-description"></p><div class="guide-actions"><button id="guide-prev" class="btn btn-secondary" type="button">Indietro</button><button id="guide-next" class="btn btn-primary" type="button">Avanti</button></div></section>';
  document.body.append(overlay);
  const $ = id => overlay.querySelector(`#${id}`);
  const clearHighlight = () => document.querySelectorAll('.guide-target, .guide-nav').forEach(node => node.classList.remove('guide-target', 'guide-nav'));
  const close = () => { clearHighlight(); overlay.hidden = true;
    const trigger = document.getElementById('btn-account-menu');
    if(trigger) trigger.focus(); else guide.focus();
  };
  function showPanel(title, description, tour = true) {
    clearHighlight();
    overlay.hidden = false;
    $('guide-title').textContent = title;
    $('guide-description').textContent = description;
    $('guide-progress').textContent = tour ? `${index + 1} / ${steps.length}` : 'App sul dispositivo';
    $('guide-prev').hidden = !tour || index === 0;
    $('guide-next').textContent = tour && index < steps.length - 1 ? 'Avanti' : 'Fine';
    if (tour) {
      if (document.getElementById('dashboard').hidden) document.getElementById('btn-home').click();
      const target = document.querySelector(steps[index][0]);
      target?.classList.add('guide-target');
      target?.closest('.top-nav')?.classList.add('guide-nav');
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    $('guide-next').focus();
  }
  guide.addEventListener('click', () => { index = 0; showPanel(steps[0][1], steps[0][2]); });
  $('guide-close').addEventListener('click', close);
  $('guide-prev').addEventListener('click', () => { index--; showPanel(steps[index][1], steps[index][2]); });
  $('guide-next').addEventListener('click', () => {
    if (overlay.querySelector('#guide-progress').textContent === 'App sul dispositivo' || index === steps.length - 1) return close();
    index++; showPanel(steps[index][1], steps[index][2]);
  });
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  document.addEventListener('keydown', event => {
    if (overlay.hidden) return;
    if (event.key === 'Escape') close();
    if (event.key === 'Tab') {
      const focusable = [...overlay.querySelectorAll('button:not([hidden])')];
      if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0].focus(); }
    }
  });
}
