# Ordinanze di navigazione — beta isolata

Non pronta per impiego operativo. La validità giuridica, la copertura delle fonti e la pertinenza geografica non sono garantite. Il documento originale e le comunicazioni ufficiali prevalgono.

## Acquisizione e archivio

- API autenticata `GET /api/ordinances`: indice Laguna con timeout e cache; le altre fonti restano manuali.
- `node scripts/probe-ordinances-laguna.mjs`: prova sequenziale (massimo 10 PDF per invocazione CLI, 8 MiB ciascuno), usa Poppler (`pdfinfo`, `pdftotext`) installato **fuori da Render**.
- `node scripts/probe-ordinances-comune.mjs`: richiede Playwright e Chromium nel solo ambiente di collaudo; attende la tabella pubblica. Prima pagina soltanto, nessun accesso autenticato, nessuna enumerazione di ID. Analizza i PDF con link HTTPS diretto al dominio comunale, max 5 allegati per scheda; i nomi senza link sono registrati, ma non viene inventato alcun endpoint. Gli allegati dinamici e la paginazione non sono ancora collaudati.
- `node scripts/update-ordinances-archive.mjs /percorso/ordinances.json [laguna|comune]`: aggiornamento offline per ente, file atomico, singolo scrittore; non eseguirlo sulla cartella dei dati personali. Impostare `ORDINANCES_ARCHIVE_PATH` soltanto quando il file pubblico è realmente accessibile in sola lettura al server.
- Conservazione di metadati, impronte e estratti, **non** dei PDF originali. Se un file manca dall'indice non viene marcato come revocato. L'analisi precedente è distinta da quella del documento attualmente pubblicato.
- Limiti archivio: 500 revisioni, 2 MiB; superamento esplicito, nessuna cancellazione automatica. Il file è locale, non ancora sincronizzato su uno storage durevole in produzione. Su Render Free il filesystem è effimero.

## Prima del rilascio

Verificare il probe Laguna e il probe comunale su documenti reali, individuare il meccanismo ufficiale di download e paginazione del Comune; verificare il portale Guardia Costiera e il canale di pubblicazione del Provveditorato. Non importare risultati comunali privi di riferimento verificato al servizio di linea nell'elenco operativo. Distinguere le fonti storiche dalla pubblicazione attuale.

Validare il dizionario con le rotte reali del servizio. Gestire scansioni/OCR, fasce orarie, proroghe, revoche e riferimenti incrociati senza inferenze automatiche di validità. Integrare una pubblicazione esterna durevole, con provenienza verificata e timestamp di ogni fonte. Eseguire i collaudi browser su tutte le risoluzioni/temi prima del merge. Nessun deploy automatico del ramo beta.

## Evidenze temporali e copertura

Le fasce orarie anche oltre mezzanotte, i riferimenti ad altri provvedimenti e le parole di modifica/proroga/revoca sono mostrati come **citazioni da verificare**, non come rapporti giuridici applicati. La data di pubblicazione comunale resta distinta dalle date dichiarate nella scheda. I candidati comunali senza un riferimento esplicito al servizio di linea non entrano nella lista operativa; il conteggio dei candidati incompleti rimane disponibile. Nessun risultato non equivale ad assenza di ordinanze.

Fonte complementare da verificare: [vePORTO](https://veporto.it/VePorto/) ([presentazione AdSP, 15/06/2021](https://www.port.venice.it/news-ed-eventi/veporto-webapp/)). Il frontend richiede JavaScript; non è stato validato un feed pubblico di ordinanze. Non sostituisce le fonti originali, e non si attribuiscono atti a un'autorità sulla sola base del canale di ripubblicazione.

## Acquisizione verificata 04/12/2026

- Comune: 100 record reali (Traffico acqueo; Venezia Città Storica, Murano, Lido–Pellestrina). Il portale richiede gwapi.sad.ve.it e le dipendenze pubbliche cdn.datatables.net/unpkg.com; il tracciamento resta bloccato. Limite attuale: 5 pagine/100 record per esecuzione; PDF e date di validità non tutti acquisiti.
- Capitaneria: 25 record reali e 25 href documentali dalla tabella dell'ufficio 49535; la paginazione oltre la prima pagina resta da verificare. La presenza dell'href non equivale a verifica del contenuto PDF.
- Autorità Laguna: acquisizione reale dell'indice e prova PDF riuscite. Provveditorato: fonte automatica non individuata; non attribuire gli atti di altri enti al Provveditorato.
- Copia iniziale verificata: resources/ordinances-public.json, 125 record, metadati pubblici. Ramo separato ordinances-public-data, ordinances.json. Il lettore remoto usa il token dedicato o il token già configurato per lo stesso repository esclusivamente su percorso fisso in lettura; opt-out ORDINANCES_REMOTE_ENABLED=0. Se il remoto non è disponibile, fallback alla copia del deploy, con data per ente.
- Workflow ordinances-publish.yml: aggiornamento pianificato ogni 6 ore e lancio manuale; acquisizione con permessi di lettura, pubblicazione su ramo dati separato, nessun accesso al database. Il limite corrente è 500 revisioni/2 MiB; al superamento si interrompe con errore esplicito, non elimina atti. Il primo ciclo di pubblicazione va verificato dopo integrazione.
- Il criterio di inclusione è più ampio della versione iniziale: navigazione, sicurezza e viabilità acquea di Venezia e isole; la linea è una mera informazione. I record incerti restano visibili.
