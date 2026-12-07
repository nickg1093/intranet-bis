# Revisione mirata v137

Base: dc0ee1400a4500ec220c0ed717f4cbc1a998de3b. Riferimenti: anteprime Gestione utenti e Cambi turno (5 pagine), prove v136 (3 pagine). Le date del modello API restano own_date = lavoro ceduto, other_date = lavoro ricevuto; l’interfaccia presenta prima il riposo personale in modalità Due giornate.

## Conservare
- Motore makeBundleEngine, snapshot, projectedRows, regole R/RC, privacy, lock, transazioni e idempotenza: già verificati dai test bundle. Nessuna modifica allo schema o all’API.
- Mittente delle nuove pratiche di Bacheca: owner dell’offerta. La guida v136 era inesatta. Le pratiche precedenti conservano sender_id.
- Test email, calcolo retributivo, recupero operazioni, notifiche e archivio documentale: mantenuti.
- Ordinanze e Venezia TPL: nessun file specifico modificato.

## Refactor effettivi
- Funzioni pure di selezione date, testabili senza DOM; payload esplicito, non include la modalità grafica.
- Mappe own/peer per data, eliminate scansioni ripetute dei candidati durante il rendering.
- Confronto della verifica con l’oggetto pending per non aprire una revisione obsoleta.
- Gestione utenti: una sola bozza isolata nella finestra, elenco non riscritto durante il caricamento; riuso selettori e conferme. Gruppo invariato omesso quando assente (contratto API esistente).
- Aggiornamento versione cache e import dei moduli modificati.

## Rinviati per rischio
- Riscrittura generale del motore turni, frammentazione di app.js e uniformazione globale delle finestre: richiedono un progetto separato con test specifici di navigazione, accesso, concorrenza e prestazioni. Nessun beneficio misurato sufficiente per introdurre queste modifiche in v137.
- Revisione integrale di tutti i file fuori dal perimetro: non eseguita; non si dichiara un audit esaustivo. Nessuna modifica a dipendenze, file generati o archivi dati.

## Evidenze
- Test unitari date e ricerca guida; test preesistenti di atomicità e mittente Bacheca.
- Test browser Cambio turno e Audit UX adattati al nuovo editor; screenshot generati dai workflow con fixture.
- Prima: PDF anteprime e prove v136; non sono screenshot rigenerati in questa revisione. Dopo: artefatti workflow.
