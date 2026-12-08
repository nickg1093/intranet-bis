// Guida breve sul contenuto reale dell'interfaccia. Nessun dato personale
// viene salvato nel dispositivo; l'installazione è una scelta dell'utente.
import {initGuide,showInstallHelp} from './guide-ui.js?v=7';
export function initOnboarding({getAccount}={}) {
  const install = document.getElementById('btn-install');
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
    showInstallHelp(install,instructions);
  });

  initGuide({getAccount});
}
