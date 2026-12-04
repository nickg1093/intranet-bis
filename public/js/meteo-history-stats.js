// Riepilogo degli estremi sulle misurazioni reali nell'intervallo scelto.
// Per il vento la direzione non ha un estremo utile: viene abbinata all'istante
// del minimo/massimo della velocità media o della raffica.
const hasValue = (reading, key) =>
  typeof reading?.[key] === 'number' && Number.isFinite(reading[key]) &&
  !(key === 'value' && (reading.lowerBound || reading.upperBound)) &&
  Number.isFinite(Date.parse(reading.time));

const COMPASS_16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];

export function cardinalPoint(degrees) {
  if (typeof degrees !== 'number' || !Number.isFinite(degrees) ||
      degrees < 0 || degrees > 360) return null;
  return COMPASS_16[Math.floor(((degrees % 360) + 11.25) / 22.5) % 16];
}
export function windDirectionLabel(degrees) {
  const point = cardinalPoint(degrees);
  return point === null ? '—' : Math.round(degrees) + '° (' + point + ')';
}
export function extremaFor(readings, key) {
  const records = (Array.isArray(readings) ? readings : []).filter(item => hasValue(item, key));
  if (!records.length) return { min: null, max: null, count: 0 };
  let min = records[0], max = records[0];
  for (const record of records.slice(1)) {
    if (record[key] < min[key]) min = record;
    if (record[key] > max[key]) max = record;
  }
  const sample = row => ({
    value: row[key], time: row.time,
    direction: cardinalPoint(row.direction) === null ? null : row.direction
  });
  return { min: sample(min), max: sample(max), count: records.length };
}
export function historyExtrema(data) {
  const specs = data?.metric === 'vento'
    ? [
      { key: 'value', label: 'Velocità media', unit: 'km/h' },
      { key: 'gust', label: 'Raffica', unit: 'km/h' }
    ] : [{ key: 'value', label: 'Misura', unit: data?.unit || '' }];
  return specs.map(spec => ({ ...spec, ...extremaFor(data?.points, spec.key) }));
}

