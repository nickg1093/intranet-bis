# Accesso responsabile ai dati meteomarini

Progetto indipendente: https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html

- Identità dichiarata, HTTPS, una richiesta alla volta verso dati.venezia.it, almeno 10 s fra gli avvii per processo, priorità marea, cache ETag e Last-Modified, orari originali delle misure.
- 403/429: pausa comune, 5/10/20/30 minuti, estesa a quanto chiesto da Retry-After (anche in formato data HTTP); 503 con Retry-After: stessa protezione. Non riprovare con un alias in caso di blocco; l'alias HTTPS esistente resta per risposte non valide o obsolete.
- `CPSM_OPEN_DATA_ENABLED=false` sospende l'acquisizione diretta dal portale dati.venezia.it; `CPSM_OFFICIAL_FILES_ENABLED=false` disabilita separatamente HTML e CSV di www.comune.venezia.it. La cache non inventa nuove misurazioni; fonti indipendenti e storico restano operativi.
- I file HTML/CSV ufficiali già utilizzati hanno una coda separata per il sito istituzionale e rispettano il proprio blocco. Il robots.txt del sito istituzionale specifica Crawl-delay 10 e Disallow sui percorsi /sites/default/files/; il suo ambito è quello dei crawler. La modalità di accesso automatico diretto ai file va confermata con il gestore, altrimenti disattivare tale fonte. Il robots.txt di dati.venezia.it non era accessibile alla verifica: ciò non equivale ad autorizzazione.
- La pausa e la coda sono per processo; Venezia TPL e GitHub Actions non condividono ancora stato persistente o acquisitore. Non aumentare istanze o frequenza. Un eventuale consolidamento va collaudato prima di introdurre un punto di guasto comune.
- Le fonti, la licenza e le elaborazioni sono descritte nella pagina pubblica. Il recapito del referente si trova nell'informativa già esistente. Nessun dato interno viene esposto nella nuova pagina.

Riferimento ufficiale: https://www.comune.venezia.it/it/node/7429

- Livello: CPSM JSON prioritario, tabella ufficiale CPSM se non disponibile, ISPRA Punta della Salute come ulteriore riserva (solo misure entro la soglia operativa preesistente). Conservazione e provenienza nell'archivio cifrato esistente. Previsioni esclusivamente CPSM. `ISPRA_TIDE_ENABLED=false` disattiva la riserva.

- Previsioni: prima `previsione.json`; se indisponibile o non valida, bollettino pubblico CPSM (https://www.comune.venezia.it/it/content/centro-previsioni-e-segnalazioni-maree-beta), senza leggere il file della segreteria escluso da robots.txt. Si acquisiscono solo gli estremi numerici del testo pubblico e si conserva l'emissione originale e la fonte nell'archivio cifrato esistente. Dati del bollettino web e relative elaborazioni CC BY-NC-SA 3.0 IT (https://creativecommons.org/licenses/by-nc-sa/3.0/it/). Cache di cinque minuti, rispetto dei blocchi. `CPSM_WEB_FORECAST_ENABLED=false` disattiva la riserva web. ISPRA previsione non integrata: formato numerico non ancora verificato.
