# Ordinanze di navigazione — beta isolata

Non pronta per impiego operativo. La validità giuridica, la copertura delle fonti e la pertinenza geografica non sono garantite. Il documento originale e le comunicazioni ufficiali prevalgono.

## Acquisizione e archivio

- API autenticata `GET /api/ordinances`: indice Laguna con timeout e cache; le altre fonti restano manuali.
- `node scripts/probe-ordinances-laguna.mjs`: prova sequenziale (massimo 10 PDF per invocazione CLI, 8 MiB ciascuno), usa Poppler (`pdfinfo`, `pdftotext`) installato **fuori da Render**.
- `node scripts/probe-ordinances-comune.mjs`: richiede Playwright e Chromium nel solo ambiente di collaudo; attende la tabella pubblica. Prima pagina soltanto, nessun accesso autenticato, nessuna enumerazione di ID. Non acquisisce ancora gli allegati dinamici.
- `node scripts/update-ordinances-archive.mjs /percorso/ordinances.json`: aggiornamento offline Laguna, file atomico, singolo scrittore; non eseguirlo sulla cartella dei dati personali. Impostare `ORDINANCES_ARCHIVE_PATH` soltanto quando il file pubblico è realmente accessibile in sola lettura al server.
- Conservazione di metadati, impronte e estratti, **non** dei PDF originali. Se un file manca dall'indice non viene marcato come revocato. L'analisi precedente è distinta da quella del documento attualmente pubblicato.
- Limiti archivio: 500 revisioni, 2 MiB; superamento esplicito, nessuna cancellazione automatica. Il file è locale, non ancora sincronizzato su uno storage durevole in produzione. Su Render Free il filesystem è effimero.

## Prima del rilascio

Verificare il probe Laguna e il probe comunale su documenti reali, individuare il meccanismo ufficiale di download e paginazione del Comune; verificare il portale Guardia Costiera e il canale di pubblicazione del Provveditorato. Non importare risultati comunali privi di riferimento verificato al servizio di linea nell'elenco operativo. Distinguere le fonti storiche dalla pubblicazione attuale.

Validare il dizionario con le rotte reali del servizio. Gestire scansioni/OCR, fasce orarie, proroghe, revoche e riferimenti incrociati senza inferenze automatiche di validità. Integrare una pubblicazione esterna durevole, con provenienza verificata e timestamp di ogni fonte. Eseguire i collaudi browser su tutte le risoluzioni/temi prima del merge. Nessun deploy automatico del ramo beta.
