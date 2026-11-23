// Per le indennita' le sole regole di assegnazione sono nel CSV.
// L'unica eccezione e' il buono pasto, suggerito in base alle ore retribuite.
export const MEAL_ALLOWANCE = Object.freeze({id:'meal',label:'Buono pasto'});
const rank = row => (row.codice === '*' ? 0 : 4) + (row.qualifica === '*' ? 0 : 2) + (row.linea === '*' ? 0 : 1);

export function allowanceDefinitions(rows) {
  const items = new Map([[MEAL_ALLOWANCE.id, MEAL_ALLOWANCE]]);
  for (const row of rows) if (!items.has(row.id)) items.set(row.id, {id:row.id,label:row.etichetta});
  return [...items.values()];
}

export function calculateAllowances(rows,{linea='*',codice='',qualifica='sailor',date='',paidMinutes=0}={}) {
  const out = Object.fromEntries(allowanceDefinitions(rows).map(({id})=>[id,0]));
  // Regola del buono pasto mantenuta nel codice e sempre modificabile manualmente.
  out.meal = Number(paidMinutes>=390);
  for (const key of Object.keys(out)) {
    if (key === 'meal') continue;
    const choices=rows.filter(row => row.id===key && date &&
      (!row.valido_dal || date>=row.valido_dal) && (!row.valido_al || date<=row.valido_al) &&
      (row.qualifica==='*' || row.qualifica===qualifica) &&
      (row.linea==='*' || row.linea.toLowerCase()===String(linea).toLowerCase()) &&
      (row.codice==='*' || row.codice.toUpperCase()===String(codice).toUpperCase()));
    choices.sort((a,b)=>rank(b)-rank(a));
    const chosen=choices[0];
    out[key]=Number(Boolean(chosen && chosen.automatico==='1' && paidMinutes>=Number(chosen.min_ore_retribuite)));
  }
  return out;
}
