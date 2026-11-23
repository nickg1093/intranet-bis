// Six summaries, natural card heights. Pack only their grid tracks on wider
// screens; text, touch targets and DOM/keyboard order are never resized.
export function initDashboardLayout(){
  const grid=document.getElementById('dashboard');if(!grid)return;
  const panels=[...grid.children],wide=matchMedia('(min-width:701px)');
  let frame=0;
  const pack=()=>{
    frame=0;
    if(!grid.getClientRects().length)return;
    grid.classList.toggle('is-packed',wide.matches);
    const gap=parseFloat(getComputedStyle(grid).rowGap)||0;
    const spans=panels.map(panel=>Math.max(1,Math.ceil((panel.getBoundingClientRect().height+gap)/(4+gap))));
    panels.forEach((panel,index)=>{
      const value=wide.matches?'span '+spans[index]:'';
      if(panel.style.gridRowEnd!==value)panel.style.gridRowEnd=value;
    });
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(pack);};
  const observer=new ResizeObserver(schedule);observer.observe(grid);panels.forEach(panel=>observer.observe(panel));
  // The dashboard can become visible again with the same dimensions.
  const visibility=new MutationObserver(schedule);visibility.observe(grid,{attributes:true,attributeFilter:['hidden']});
  wide.addEventListener('change',schedule);window.addEventListener('pageshow',schedule);schedule();
  window.addEventListener('pagehide',event=>{
    if(event.persisted)return; // Frozen documents resume their observers from BFCache.
    observer.disconnect();visibility.disconnect();wide.removeEventListener('change',schedule);
    window.removeEventListener('pageshow',schedule);cancelAnimationFrame(frame);
  });
}
