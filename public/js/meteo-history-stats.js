// Estremi delle misurazioni realmente presenti nell'intervallo selezionato.
// L'orario associato a min/max è quello della misurazione, non della raccolta server.
const hasValue = (reading, key) =>
  typeof reading?.[key] === 'number' && Number.isFinite(reading[key]) &&
  Number.isFinite(Date.parse(reading.time));
export function extremaFor(readings, key) {
  const records = (Array.isArray(readings) ? readings : []).filter(item => hasValue(item, key));
  if (!records.length) return { min: null, max: null, count: 0 };
  let min = records[0], max = records[0];
  for (const record of records.slice(1)) {
    if (record[key] < min[key]) min = record;
    if (record[key] > max[key]) max = record;
  }
  return {
    min: { value: min[key], time: min.time },
    max: { value: max[key], time: max.time },
    count: records.length
  };
}
export function historyExtrema(data) {
  const specs = data?.metric === 'vento'
    ? [
      { key: 'value', label: 'Velocità media', unit: 'km/h' },
      { key: 'gust', label: 'Raffica', unit: 'km/h' },
      { key: 'direction', label: 'Direzione', unit: '°' }
    ] : [{ key: 'value', label: 'Misura', unit: data?.unit || '' }];
  return specs.map(spec => ({ ...spec, ...extremaFor(data?.points, spec.key) }));
}
