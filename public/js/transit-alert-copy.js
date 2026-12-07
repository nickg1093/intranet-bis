// Testi operativi condivisi da elenco, avvisi e rail. Una sostituzione è
// indicata come necessaria: l'app non conosce l'unità che verrà impiegata.
export function transitAlertCopy(alert) {
  switch (alert?.action) {
    case 'associazione_mancante': return {stop:null,short:'Associazioni operative non ancora disponibili',detail:'Passaggio ricavato dal GTFS; barca e transitabilità non verificate.'};
    case 'verifica_assegnazione': return {stop:null,short:'Assegnazione da verificare',detail:'La finestra di passaggio non è attribuibile con certezza a una sola barca.'};
    case 'frazionamento_arrivo':
      return { stop: 'Tronchetto', short: 'Frazionamento a Tronchetto · altra unità necessaria fino a Ferrovia',
        detail: 'Il tratto Tronchetto → Ferrovia richiede un’altra unità.' };
    case 'vuoto_impedito':
      return { stop: null, short: 'Trasferimento a vuoto impedito',
        detail: 'L’unità assegnata non può raggiungere Ferrovia; la partenza successiva richiede un’altra unità.' };
    case 'altra_unita_partenza':
      return { stop: 'Ferrovia', short: 'Ferrovia → Tronchetto · altra unità necessaria',
        detail: alert.continuity === 'arrivo_frazionato' ? 'L’unità assegnata si ferma a Tronchetto nella corsa precedente.'
          : alert.continuity === 'vuoto_impedito' ? 'Il trasferimento a vuoto verso Ferrovia non è transitabile.'
            : 'Il passaggio previsto supera la soglia della barca assegnata.' };
    case 'rientro_vuoto':
      return { stop: null, short: 'Rientro a vuoto da verificare',
        detail: alert.continuity ? 'L’unità assegnata non raggiunge Ferrovia; verificare il rientro dell’unità sostitutiva.'
          : 'Il rientro a vuoto da Ferrovia supera la soglia prevista.' };
    case 'soglia_guglie':
      return { stop: 'Guglie', short: 'Guglie · transito oltre soglia',
        detail: 'Il passaggio previsto supera la soglia della barca assegnata.' };
    default:
      return { stop: alert?.location === 'Guglie' ? 'Guglie' : alert?.direction?.startsWith('Ferrovia') ? 'Ferrovia' : 'Tronchetto',
        short: 'Transito da verificare', detail: 'La marea o la soglia della barca non consentono una valutazione certa.' };
  }
}
