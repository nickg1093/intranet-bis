// Fasce CPSM, riferite allo zero mareografico di Punta Salute (cm).
// Fonte: https://www.comune.venezia.it/it/content/centro-previsioni-e-segnalazioni-maree-beta
// La tinta del testo può essere più scura del pittogramma per mantenere contrasto.
export function tideCategory(level) {
  if (!Number.isFinite(level)) return {label:'Dato non disponibile',css:'unknown'};
  if (level < -90) return {label:'Bassa marea eccezionale',css:'low-extreme'};
  if (level < -50) return {label:'Marea sotto i valori normali',css:'low'};
  if (level < 80) return {label:'Marea normale',css:'normal'};
  if (level < 110) return {label:'Marea sostenuta',css:'raised'};
  if (level < 140) return {label:'Marea molto sostenuta',css:'high'};
  return {label:'Alta marea eccezionale',css:'exceptional'};
}
