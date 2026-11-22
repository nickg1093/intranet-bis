// pan-y resta gestito dal browser. Un trascinamento verticale non muove il
// mirino; tap e gesto orizzontale consultano il grafico senza bloccare lo scroll.
const bindings = new WeakMap();
export function clearChartPointer(svg) { bindings.get(svg)?.(); }
export function bindChartPointer(svg, inspect) {
  bindings.get(svg)?.();
  let start = null;
  const down = event => {
    if (event.pointerType === 'touch') { start = { x:event.clientX, y:event.clientY, vertical:false }; return; }
    if (event.button === 0) { svg.focus({preventScroll:true}); inspect(event); }
  };
  const move = event => {
    if (event.pointerType !== 'touch') { inspect(event); return; }
    if (!start || start.vertical) return;
    const dx=Math.abs(event.clientX-start.x), dy=Math.abs(event.clientY-start.y);
    if (dy > 8 && dy > dx) { start.vertical=true; return; }
    if (dx > 8 && dx > dy) inspect(event);
  };
  const up = event => { if (event.pointerType === 'touch' && start && !start.vertical) inspect(event); start=null; };
  const cancel = () => { start=null; };
  const listeners = { pointerdown:down, pointermove:move, pointerup:up, pointercancel:cancel };
  for (const [name,listener] of Object.entries(listeners)) svg.addEventListener(name,listener,{passive:true});
  const stop = () => { for (const [name,listener] of Object.entries(listeners)) svg.removeEventListener(name,listener); bindings.delete(svg); };
  bindings.set(svg,stop); return stop;
}
