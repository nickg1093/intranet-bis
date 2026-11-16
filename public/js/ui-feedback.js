// Messaggi e conferme coerenti con il tema dell'app, senza finestre del browser.
export function showNotice(message, kind = 'success') {
  let host = document.getElementById('ui-notices');
  if (!host) {
    host = document.createElement('div');
    host.id = 'ui-notices';
    host.className = 'ui-notices';
    host.setAttribute('aria-live', 'polite');
    document.body.append(host);
  }
  const notice = document.createElement('div');
  notice.className = 'ui-notice';
  notice.dataset.kind = kind;
  notice.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  notice.textContent = message;
  host.replaceChildren(notice);
  setTimeout(() => { if (host.contains(notice)) notice.remove(); }, 7000);
}

export function askConfirm(message, actionLabel = 'Conferma') {
  return new Promise(resolve => {
    const previous = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ui-confirm';
    const dialog = document.createElement('section');
    dialog.className = 'modal-body surface';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'ui-confirm-title');
    dialog.setAttribute('aria-describedby', 'ui-confirm-message');
    const title = document.createElement('h2'); title.id = 'ui-confirm-title'; title.textContent = 'Conferma operazione';
    const text = document.createElement('p'); text.id = 'ui-confirm-message'; text.textContent = message;
    const actions = document.createElement('div'); actions.className = 'ui-confirm-actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn btn-secondary'; cancel.textContent = 'Annulla';
    const accept = document.createElement('button'); accept.type = 'button'; accept.className = 'btn btn-primary'; accept.textContent = actionLabel;
    const finish = value => { overlay.remove(); previous?.focus?.(); resolve(value); };
    cancel.addEventListener('click', () => finish(false));
    accept.addEventListener('click', () => finish(true));
    overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); finish(false); }
      if (event.key === 'Tab') {
        if (event.shiftKey && document.activeElement === cancel) { event.preventDefault(); accept.focus(); }
        else if (!event.shiftKey && document.activeElement === accept) { event.preventDefault(); cancel.focus(); }
      }
    });
    actions.append(cancel, accept); dialog.append(title, text, actions); overlay.append(dialog); document.body.append(overlay);
    cancel.focus();
  });
}
