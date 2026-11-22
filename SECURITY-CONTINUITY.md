# Sicurezza, informative e continuità — 22/11/2026

Aggiornamento continuità: acquisizione condivisa ogni minuto per CPSM, vePORTO e marea; CPSM usa ETag/Last-Modified e conserva tutti i campioni validi pubblicati nelle ultime 48 ore, non soltanto il più recente. I valori uguali con timestamp diversi restano distinti. Si tratta di polling dei feed HTTP utilizzati, non di un canale push dichiarato dalla fonte. Se la fonte non pubblica più un campione perso durante un'interruzione, il dato non può essere ricostruito come misura reale. Il consolidamento cifrato mantiene il batching già descritto. Su Render/Linux un conflitto dello snapshot prima dell'apertura HTTP riavvia l'avvio mediante Node 26 execve, al massimo cinque volte, rileggendo i dati correnti senza sovrascriverli; dopo l'apertura del servizio rimane il rifiuto delle scritture concorrenti. I test automatici sono 101.

## Audit e architettura

La copia locale attuale è `D:\Downloads\intranet-bis`, branch `main` del repository privato `nickg1093/intranet-bis`. La precedente cartella sul Desktop non era più presente al momento dell'implementazione. L'app usa Express, JavaScript modulare senza framework, CSS con due temi, SQLite e snapshot compressi cifrati AES-256-GCM nel ramo `intranet-encrypted-data`. Non sono stati introdotti database, dischi a pagamento o altri servizi. I CSV in `resources` non sono stati sostituiti.

| Area | File esaminati | Situazione precedente e adattamento |
| --- | --- | --- |
| Accessi/API | `src/app.js`, `src/middleware/auth.js`, `src/routes/auth.routes.js`, `chat.routes.js`, `admin.routes.js` | Cookie HttpOnly/SameSite, ruoli e qualifiche distinti, SQL parametrizzato, verifica origine e limiti richieste già presenti. Aggiunti limiti espliciti ai parser, risposte JSON prive di stack, no-store sulle API, CSP PWA esplicita, HSTS in HTTPS produzione e display-capture disabilitato per l'origine. |
| Privacy | `public/legal.html`, `public/js/privacy-ui.js`, `src/services/privacy.js`, `src/routes/privacy.routes.js`, `src/config/database.js` | Scelte granulari e revoca già presenti. Aggiunti riferimenti per finalità, lettura completa nel dialogo, impronta dell'informativa, copia unica versionata, verifica dell'hash mostrato, revoca delle scelte precedenti e revoca della Discussione anche dopo la perdita della qualifica. |
| Mobile/grafici | `public/css/app.css`, `public/js/tide-chart.js`, `meteo-history-ui.js`, `visibility.js` | La marea aveva già mirino e pan-y; lo storico meteo riduceva un SVG largo 720 px. Ora gli assi seguono la larghezza reale, le date lunghe usano due righe, i grafici condividono una gestione pointer che lascia scorrere verticalmente la pagina, con tastiera e pulsanti di consultazione. |
| Deterrenza | `public/js/report-watermark.js`, `discussion.js` | Canvas già limitato alla cronologia Discussione, con compositore escluso. Aggiunti jitter deterministici, scale/opacità/inclinazioni diverse e riferimento leggibile matricola/codice; limite dei pixel del canvas. `content-guard.js` applica blocchi mirati e maschera l'app quando perde focus. |
| Storico | `src/services/tide.service.js`, `meteo-history.service.js`, `visibility.service.js`, `cpsm-meteo.service.js`, `metar-visibility.service.js`, `github-store.js`, `src/server.js` | Misure e previsione erano già persistite in SQLite/GitHub, ma la prima lettura dipendeva dalla rete e la chiusura non attendeva l'ultimo salvataggio. Aggiunta ricostruzione immediata da SQLite, aggiornamento in sottofondo, chiusura con drenaggio dei collector e controllo dello SHA remoto per impedire sovrascritture concorrenti. |

## Informazioni e scelte prima dell'attivazione

`legal.html` è pubblico e conserva selezione, copia, stampa e link alle fonti. I dialoghi mostrano la sintesi per finalità, collegamenti normativi e un pannello espandibile con il testo completo della stessa versione. Accettazione e rifiuto hanno pulsanti equivalenti; non sono preselezionati consensi e non è richiesto di scorrere fino in fondo per simulare una lettura. Chiudere il dialogo non abilita la funzione.

Calendario e Discussioni richiedono consensi separati; le avvertenze operative e le istruzioni amministrative sono prese visione, senza trasformarle in consensi o rinunce. L'app non raccoglie le causali sanitarie eliminate in precedenza. Le note libere rimangono soggette all'avvertenza di non inserirvi diagnosi o dati di terzi.

La prova conserva utente, finalità, scelta, versione, testo sintetico, hash della policy e hash dell'informativa completa. `privacy_notice_documents` conserva una sola copia completa per hash, invece di moltiplicarla per ogni account. L'esportazione personale include le copie collegate alle decisioni dell'interessato. Le vecchie prove non sono alterate per attribuire loro testi non mostrati all'epoca.

Un cambiamento dell'informativa invalida la scelta corrente, ma non rende impossibile la revoca: il riepilogo conserva la scelta precedente e rileva l'esistenza di dati della funzione. Il server verifica anche l'hash trasmesso dal dialogo; una vecchia pagina non può accettare silenziosamente un testo nuovo con lo stesso numero di versione.

I cookie e gli storage tecnici sono descritti separatamente. Non è stato aggiunto un banner di consenso per strumenti pubblicitari inesistenti. Prima di introdurre strumenti non tecnici occorrerà rivalutarli e, dove dovuto, ottenere una scelta preventiva.

## Limiti delle protezioni visive

I blocchi di selezione/copia riguardano Discussione e pannelli personali/amministrativi. Campi modificabili, link, informative e dati ambientali/orari pubblici restano utilizzabili. Il codice non legge né cancella la clipboard e non tenta di disabilitare DevTools. La filigrana rimane esclusivamente nella cronologia Discussione, non nel compositore o nelle altre sezioni.

Il mascheramento reagisce a `blur`, `visibilitychange` e agli eventi di ciclo pagina. Rientrando nella finestra, il contenuto è ripristinato quando il documento è visibile e ha focus. Il browser può non trasmettere un evento in tempo per un'anteprima del sistema operativo. `Permissions-Policy: display-capture=()` limita l'API di cattura avviata da questa origine: non vieta catture dell'OS, di altre applicazioni o di una fotocamera.

Canvas e osservatori aumentano la deterrenza, non sono DRM. Chi controlla il browser può disattivare codice/stili o leggere le risposte delle API che è autorizzato a ricevere. Screenshot, registrazione e rimozione AI non sono impedibili in modo assoluto in una normale PWA. Il micro-pattern consente un confronto con un token candidato integro; non è validato come prova forense o come identificazione autonoma dopo ritocchi. Non è presente un canale di caricamento allegati: la funzione di composizione delle immagini resta una predisposizione e non distribuisce originali.

## Persistenza e riavvio

- SQLite conserva misure meteo e marea con timestamp della fonte e chiavi di deduplicazione. La retention attiva delle osservazioni è 48 ore; il grafico marea mostra le ultime 6 ore e le prossime 18. Il bollettino ufficiale salvato è riutilizzato solo entro i controlli di validità già esistenti.
- `meteo-snapshot.service.js` ricostruisce le ultime letture dalle righe persistite; `readStoredTideData` ricostruisce misura, storia e previsione. Le chiamate alle fonti avvengono in sottofondo quando esistono dati archiviati. Valori vecchi sono riconoscibili e non diventano misure attuali.
- La marea è attuale entro 15 minuti; le misure meteo lagunari entro 25 minuti, i METAR entro la propria finestra di 100 minuti. Senza marea recente, un transito non è autorizzato dal dato storico. Non viene ancorata una previsione a una vecchia misura come se fosse osservata adesso.
- Una chiusura ordinata interrompe i timer, attende le acquisizioni in corso e consolida lo snapshot cifrato prima di uscire. Il budget è 25 secondi, compatibile con il normale tempo di arresto del servizio. Nei log compare `Archivio consolidato; chiusura completata.` solo dopo il completamento.
- Render free ha un filesystem effimero. La durabilità remota dipende dall'ultimo commit cifrato confermato, non dall'esistenza del file temporaneo. Un `SIGKILL`, un guasto o rete assente prima del consolidamento possono perdere la coda recente; non è promessa perdita zero. I collector mantengono le finestre di consolidamento di 5 minuti per il meteo e 15 per la marea; altre scritture confermate possono consolidarle prima. La chiusura ordinata tenta il consolidamento finale.
- Il modello resta a singola istanza scrivente. Se il blob remoto cambia rispetto a quello letto, la scrittura viene rifiutata senza sovrascrivere gli altri dati. Occorre fermare l'istanza concorrente e ripartire dallo snapshot corrente; non forzare lo SHA o eseguire due copie configurate sullo stesso ramo. Per i test usare un DB isolato e disabilitare lo store remoto.
- Per contenere il rischio di esaurire 512 MB sono limitati cache SQLite (8 MB), database snapshot (64 MB), archivio compresso/cifrato (25 MB) e canvas della filigrana (3 milioni di pixel). I limiti provocano un errore esplicito anziché tentare allocazioni illimitate. Le query dello storico restano limitate a 2200 punti.
- Non sono aggiunti polling per la filigrana o servizi esterni. Cache delle fonti condivise, ETag, cronologie limitate e una sola copia delle informative riducono il traffico. Il tetto di 5 GB resta da confrontare con il consumo reale del workspace Render: il codice non certifica né impone il contatore del fornitore.

### Come verificare

1. Nella cartella del progetto, con Node 26, eseguire `npm ci` e `npm test`. I test usano archivi temporanei e disabilitano le credenziali GitHub prima degli import.
2. Il test `snapshot cifrato: storico, previsione e timestamp sopravvivono in un processo nuovo senza rete` crea misure, cifra uno snapshot, lo decifra su un altro file e avvia un nuovo processo Node senza fonti di rete; verifica punti e bollettino ripristinati. Il test di conflitto prova che un archivio remoto nuovo non viene sovrascritto.
3. In locale, con una configurazione che non scriva nell'archivio di produzione, aprire Marea e Meteo, attendere letture reali, annotare gli orari, arrestare normalmente il server e riavviarlo. Gli stessi timestamp devono restare nello storico. Disattivare temporaneamente la rete solo nell'ambiente di prova: i valori già archiviati rimangono visibili, con stato coerente con la loro età.
4. In produzione verificare il log di chiusura e il commit di ripristino, poi confrontare gli orari delle letture prima/dopo un normale deploy. Non cancellare lo storico, non ruotare la chiave e non riscrivere manualmente il ramo dati per fare questa prova.
5. Su telefono provare tap, gesto orizzontale e scorrimento verticale su entrambi i grafici; tastiera con frecce/Home/End; temi chiaro/scuro e zoom del testo. Provare copia nei campi e nell'informativa e blocco nei pannelli privati. Uscire/rientrare nell'app verificando il mascheramento, senza considerarlo un blocco screenshot.

## Fonti autorevoli e responsabilità organizzative

Verificate il 22/11/2026 e collegate anche nell'informativa:

- [GDPR](https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:32016R0679): artt. 4–7, 9, 12–22, 24–25, 28–30, 32–35, 44 e seguenti, 77.
- [Codice Privacy del Garante](https://www.garanteprivacy.it/codice): D.Lgs. 196/2003, come modificato dal D.Lgs. 101/2018; artt. 2-quaterdecies e 122.
- [Garante: cookie, 10 giugno 2021](https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9677876).
- [EDPB: Linee guida 05/2020 sul consenso](https://www.edpb.europa.eu/documents/guideline/guidelines-052020-on-consent-under-regulation-2016679_en).
- [D.Lgs. 200/2021](https://www.gazzettaufficiale.it/eli/id/2021/11/30/21G00213/SG), modifica del D.Lgs. 36/2006 sul riutilizzo dei dati.
- [Comune di Venezia: open data CPSM](https://www.comune.venezia.it/it/node/7429). Le licenze possono differire tra prodotti: non è attribuita una licenza generica a tutto il materiale. I link ai JSON originali e alle fonti restano accessibili.
- [W3C Screen Capture](https://www.w3.org/TR/screen-capture/): perimetro dell'API e della Permissions Policy, distinto dalle catture del sistema operativo.

Il titolare deve verificare ruoli effettivi, istruzioni degli amministratori, basi giuridiche e bilanciamenti, accordi applicabili ai fornitori, trasferimenti internazionali, conservazione delle prove e bonifica delle copie. La cifratura non è anonimizzazione né esenzione dal GDPR. La sostituzione autorizzata della cronologia del ramo dati su revoca non certifica la cancellazione fisica di blob GitHub o copie scaricate. Questi aspetti sono descritti in `PRIVACY-OPERATIONS.md`: nessun codice o disclaimer può garantire l'assenza di responsabilità o sostituire una verifica professionale sul trattamento effettivo.
