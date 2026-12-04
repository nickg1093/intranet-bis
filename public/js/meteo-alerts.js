// Le soglie dell'interfaccia segnalano attenzione, non provvedimenti navigazione.
export function meteoAlert(metric, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (metric === 'visibilita' && value <= 150 && value >= 0)
    return { label: 'Attenzione: visibilità pari o inferiore a 150 m' };
  if (metric === 'vento' && value > 50)
    return { label: 'Attenzione: vento superiore a 50 km/h' };
  return null;
}

