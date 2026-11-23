# Consolidamento del ramo e logo PWA · 23/11/2026

## Confronto
Base main: fe699d7d95406a7e831ec30d76d014b5f9ba9b49.
Ramo esaminato: feature/personal-notifications-push, 973ad64069699ccc2ff24b83d55bf9c70ca425e4.
Il ramo contiene 57 commit successivi alla base, 33 file aggiunti/modificati/eliminati. Nessuna modifica di main viene esclusa.

## Contenuti preservati
- Badge delle Discussioni locali per account e imbarcazione; badge approvazioni distinto.
- Accesso Discussioni soltanto Comandante/Ispettore, privacy e filigrana soltanto nello storico messaggi.
- Cataloghi e associazioni tramite CSV, storico, periodi permanenti, controllo sovrapposizioni.
- Indennità dinamiche da CSV; A.U. 15 Arancio soltanto comandante; buono pasto da 390 minuti con correzione manuale.
- Assegnazioni quotidiane, copia assistita e storico. Nessun collegamento permanente barca/catalogo.
- Stile unificato, calendario, meteo e transiti; manualità dei turni e formule ordinarie invariate.

## Compatibilità risolta
- Conflitti di barra e service worker: logo PWA con barca gialla e due onde, cache v46, SVG/PNG/Apple/maskable.
- Nessuna Web Push, centro notifiche, suono, vibrazione o notifica del dispositivo. Le tabelle storiche restano presenti.
- Il reset conserva lo storico delle assegnazioni; la cancellazione definitiva risponde 409 quando esiste anche solo questo storico. L’esportazione personale contiene soltanto le modifiche proprie.
- I riepiloghi delle Discussioni condividono richieste e una cache soltanto in RAM sul dispositivo, separata per account. ETag e 304 evitano di ritrasferire l’intero elenco invariato. Le API private non entrano nel service worker.
- La manutenzione resta esclusivamente manuale tramite i CSV: nessun importatore aggiunto.

## Verifiche
121 test locali superati. Validazione: 67 turni, 285 tratti GTFS, 3 regole indennità; zero problemi. Comprende serie automatiche/manuali, qualifica, storico invariato, copia senza sovrascrittura, letture per account e richieste condizionali. Il database di produzione non viene aperto nei test.

## Dati e pubblicazione
Non sono stati letti o modificati il ramo intranet-encrypted-data, i segreti, i backup remoti o i dati dei dipendenti. Il nuovo schema è additivo e idempotente: machine_assignment_events e relativo indice. La normale inizializzazione in produzione avverrà soltanto dopo un futuro deploy autorizzato.

Il commit finale usa [skip render]: l’integrazione in main non richiede né avvia una pubblicazione Render. La semantica del marcatore è documentata da Render: https://render.com/docs/deploys#skipping-an-auto-deploy . Verificare comunque che il servizio mantenga il commit precedentemente online. Un successivo deploy manuale resta una fase separata.
