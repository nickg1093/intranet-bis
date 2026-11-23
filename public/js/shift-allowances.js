// Motore dichiarativo condiviso tra browser e server (un flag per giornata).
// Le regole CSV non contengono formule eseguibili.
export const LEGACY_ALLOWANCES = Object.freeze([
  { id:'agent10', label:'Agente unico 10 €' },
  { id:'agent15', label:'Agente unico 15 €' },
  { id:'cash', label:'Indennità cassa' },
  { id:'meal', label:'Buono pasto' }
]);
const rank = row => (row.codice === '*' ? 0 : 4) + (row.qualifica === '*' ? 0 : 2) + (row.linea === '*' ? 0 : 1);
export function allowanceDefinitions(rows) {
  const result = new Map(LEGACY_ALLOWANCES.map(x => [x.id, x]));
  for (const row of rows) if (!result.has(row.id)) result.set(row.id, {id:row.id,label:row.etichetta});
  return [...result.values()];
}
export function calculateAllowances(rows,{linea='*',codice='',qualifica='sailor',date='',paidMinutes=0}={}) {
  const out = Object.fromEntries(allowanceDefinitions(rows).map(x => [x.id,0]));
  for (const key of Object.keys(out)) {
    const candidates=rows.filter(r=>r.id===key && date>=r.valido_dal && date<=r.valido_al &&
      (r.qualifica === '*' || r.qualifica === qualifica) &&
      (r.linea === '*' || r.linea.toLowerCase()===String(linea).toLowerCase()) &&
      (r.codice === '*' || r.codice.toUpperCase()===String(codice).toUpperCase()));
    candidates.sort((a,b)=>rank(b)-rank(a));
    const rule=candidates[0];
    out[key]=Number(Boolean(rule && rule.automatico==='1' && paidMinutes >= Number(rule.min_ore_retribuite)));
  }
  return out;
}
