// Ordinary row flow preserves visual, DOM and keyboard order at every width.
// Heights remain natural; no dense packing can move a later panel above one
// that precedes it in the user's account preferences.
export function initDashboardLayout(){
  const grid=document.getElementById('dashboard');
  grid?.classList.remove('is-packed');
}
