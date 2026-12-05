// Shared keyboard behavior for static and dynamically created dialogs.
// Each feature keeps ownership of confirmation, saving and dismissal.
export function initDialogFocus() {
  let current = null;
  const previous = new WeakMap();
  const visible = element => element.getClientRects().length > 0;
  const top = () => [...document.querySelectorAll('dialog:modal')].filter(visible).at(-1) || [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].filter(visible).at(-1);
  const controls = dialog => [...dialog.querySelectorAll('button,a[href],input,select,textarea,[tabindex]')]
    .filter(node => !node.disabled && node.tabIndex >= 0 && visible(node));
  const sync = () => {
    const next = top();
    if (next === current) return;
    const closed = current;
    current = next;
    if (closed && !visible(closed)) {
      const target = previous.get(closed);
      if (target?.isConnected && (!next || next.contains(target))) target.focus();
      previous.delete(closed);
    }
    if (!next) return;
    if (!previous.has(next)) previous.set(next, document.activeElement);
    if (!next.contains(document.activeElement)) {
      next.tabIndex = -1;
      (controls(next)[0] || next).focus();
    }
  };
  document.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const dialog = top();
    if (!dialog) return;
    const items = controls(dialog), first = items[0], last = items.at(-1);
    if (!first) { event.preventDefault(); dialog.focus(); return; }
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      event.preventDefault(); first.focus();
    }
  }, true);
  const observer = new MutationObserver(sync);
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','open']});
  sync();
}
