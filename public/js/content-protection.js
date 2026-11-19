// Deterrente alla copia accidentale: non impedisce acquisizioni di schermo,
// fotografie o ispezione dei contenuti già ricevuti dal browser autorizzato.
const editable = target => target instanceof Element && Boolean(target.closest('input, textarea, [contenteditable="true"]'));
for (const name of ['copy', 'cut', 'contextmenu', 'dragstart', 'selectstart']) {
  document.addEventListener(name, event => {
    if (!editable(event.target)) event.preventDefault();
  });
}
