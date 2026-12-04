/** Cambia il nome visualizzato, conservando l'indirizzo configurato. */
export function aliUtilitySender(configured) {
  const value=String(configured||'').trim();
  const bracket=/^[^<>]*<([^<>]+)>$/.exec(value);
  const address=(bracket?.[1]||value).trim();
  if(!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(address))throw Error('Mittente email non valido.');
  return {name:'ALI Utility',address};
}
