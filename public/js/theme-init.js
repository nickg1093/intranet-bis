// Applica il tema prima del foglio di stile, anche nella pagina di accesso.
// Senza scelta esplicita segue il dispositivo e i suoi cambi successivi.
(() => {
  const root = document.documentElement;
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const preferred = () => {
    if(root.dataset.accountTheme)return root.dataset.accountTheme==='system'?(system.matches?'dark':'light'):root.dataset.accountTheme;
    try {
      const saved = localStorage.getItem('intranet.theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch { /* Memoria locale non disponibile. */ }
    return system.matches ? 'dark' : 'light';
  };
  root.dataset.theme = preferred();
  system.addEventListener('change', () => { root.dataset.theme = preferred(); });
})();
