// Native details preserves Enter/Space and focus behavior. One shared SVG and
// explicit state serve both static sections and dialogs inserted later.
export function enhanceDisclosure(details) {
  const summary = details.querySelector(':scope > summary');
  if (!summary || summary.dataset.disclosureReady) return;
  summary.dataset.disclosureReady = 'true';
  let icon = [...summary.querySelectorAll(':scope > svg')].find(svg =>
    svg.querySelector('use')?.getAttribute('href') === '/icons/sprite.svg#i-chevron-down');
  if (!icon) {
    icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const use = document.createElementNS(icon.namespaceURI,'use');
    use.setAttribute('href','/icons/sprite.svg#i-chevron-down');
    icon.append(use);
    summary.append(icon);
  }
  icon.classList.add('ic','disclosure-chevron');
  icon.setAttribute('aria-hidden','true');
  const sync = () => summary.setAttribute('aria-expanded',String(details.open));
  details.addEventListener('toggle',sync);
  sync();
}
let observer;
export function initDisclosures() {
  if (observer) return;
  document.querySelectorAll('details').forEach(enhanceDisclosure);
  observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (node.matches('details')) enhanceDisclosure(node);
      if(node.matches('summary') && node.parentElement?.matches('details'))enhanceDisclosure(node.parentElement);
      node.querySelectorAll('details').forEach(enhanceDisclosure);
    }
  });
  observer.observe(document.body,{childList:true,subtree:true});
}
