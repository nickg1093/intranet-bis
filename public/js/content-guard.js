// Deterrenza web, non DRM: screenshot OS, fotocamere esterne e DevTools
// restano fuori dal controllo della pagina. Nessuna lettura/scrittura clipboard.
const PRIVATE = '.discussion-history,#shift-calendar,#shift-summary,#shift-detail,#admin-users,#modal-profile';
const EXEMPT = 'input,textarea,select,a,[contenteditable="true"],[data-copy-allowed],.privacy-screen,.legal-document';
export function initContentGuard() {
  const scope = target => target instanceof Element && !target.closest(EXEMPT) && target.closest(PRIVATE);
  const prevent = event => { if (scope(event.target)) event.preventDefault(); };
  for (const type of ['copy','cut','contextmenu','selectstart','dragstart']) document.addEventListener(type, prevent);
  const keys = event => {
    if (!(event.ctrlKey || event.metaKey) || !['c','x','p'].includes(event.key.toLowerCase())) return;
    const anchor = window.getSelection()?.anchorNode;
    const selected = anchor instanceof Element ? anchor : anchor?.parentElement;
    if (!event.target.closest?.(EXEMPT) && (scope(event.target) || scope(selected))) event.preventDefault();
  };
  document.addEventListener('keydown', keys);
  const shield = document.createElement('div'); shield.className = 'capture-shield'; shield.hidden = true;
  shield.setAttribute('role','status');
  shield.innerHTML = '<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-lock"/></svg><strong>Contenuti riservati</strong><span>Torna all’app per continuare.</span>';
  document.body.append(shield);
  const conceal = () => { document.documentElement.classList.add('app-concealed'); shield.hidden = false; };
  const reveal = () => {
    if (document.hidden || !document.hasFocus()) return;
    document.documentElement.classList.remove('app-concealed'); shield.hidden = true;
  };
  const visibility = () => document.hidden ? conceal() : reveal();
  window.addEventListener('blur', conceal); window.addEventListener('focus', reveal);
  window.addEventListener('pagehide', conceal); window.addEventListener('pageshow', reveal);
  document.addEventListener('visibilitychange', visibility);
  // Permette al ciclo di vita/test di smontare tutti i deterrenti senza residui.
  return () => {
    for (const type of ['copy','cut','contextmenu','selectstart','dragstart']) document.removeEventListener(type, prevent);
    document.removeEventListener('keydown',keys); document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('blur',conceal); window.removeEventListener('focus',reveal);
    window.removeEventListener('pagehide',conceal); window.removeEventListener('pageshow',reveal);
    document.documentElement.classList.remove('app-concealed'); shield.remove();
  };
}
