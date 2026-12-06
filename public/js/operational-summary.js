// Pure presentation rules shared by the Home and its regression tests.
// Counts describe tide-related checks, never overall service regularity.
export function operationalLineState(line) {
  if(!line || !line.available)return {color:'gray',title:'Valutazione incompleta',detail:'Orari o dati di valutazione non disponibili'};
  const critical=(line.blocked||0)+(line.replacement||0);
  const incomplete=(line.unknown||0)+(line.unassigned||0)+(line.unresolved||0);
  const details=[];
  if(critical)details.push(`${critical} ${critical===1?'passaggio da verificare':'passaggi da verificare'}`);
  if(line.unassigned)details.push(`${line.unassigned} ${line.unassigned===1?'turno macchina non assegnato':'turni macchina non assegnati'}`);
  if((line.unknown||0)>(line.assignmentUnknown||0))details.push('Marea o soglie insufficienti');
  if(line.unresolved)details.push(line.assignmentUnknown?'Assegnazioni o associazioni da verificare':'Associazioni corse da completare');
  if(!line.evidence_valid && !line.unknown)details.push('Marea o previsione non aggiornate');
  if(critical)return {color:'red',title:'Verifiche necessarie',detail:details.join(' · ')};
  if(incomplete || !line.evidence_valid)return {color:'gray',title:'Valutazione incompleta',detail:details.join(' · ')};
  if(!Number.isFinite(line.assessed))return {color:'gray',title:'Valutazione incompleta',detail:'Numero di passaggi valutati non disponibile'};
  if(line.assessed===0)return {color:'gray',title:'Nessun transito previsto',detail:'Nessun passaggio previsto nel periodo'};
  return {color:'green',title:'Nessuna criticità rilevata',detail:`${line.assessed} ${line.assessed===1?'passaggio valutato':'passaggi valutati'}`};
}
