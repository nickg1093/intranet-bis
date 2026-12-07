# Autorizzazioni operative — area di sviluppo, NON distribuire

Base: d41f1aac66b48757d799c91d7d0704dfbff2732b. I due pacchetti pilota v1/v2 sono stati letti: nessun flag ALI_SECTION_ACCESS_PILOT, nessuna tabella dei piloti e nessuna loro restrizione sovrapposta sono stati copiati. Il catalogo è inventario di azioni; solo le azioni marcate integrate sono utilizzati dal resolver. Non costituisce copertura della PWA.

## Vincoli
- L'informativa attuale delle Discussioni dichiara Comandante/Ispettore, conservazione 30 giorni dall'ultima risposta. Occorre un pubblico per messaggio, conservazione del pubblico originale, un'estensione autorizzata e tracciata e una nuova scelta dell'interessato dove necessaria. Non modificare la privacy policy per rendere vera una concessione senza questo passaggio.
- Il pannello non deve consentire al delegato di approvare o attribuirsi ruoli che cambiano il proprio mandato. Integrare ciclo di vita account, ultimo gestore, delega/ritiro mandato e ripristino cifrato prima di pubblicare le scritture amministrative.
- Risposte aggregate: Marea restituisce storico insieme a misura e previsione; Partenze include assegnazioni; Documenti usa admin per lettura bozze separatamente da scrittura con presa visione. Occorre separare i dati senza cambiare la base preesistente.
- Export privacy e export dei propri cambi prima del gate consenso sono diritti/operazioni personali protette, non export amministrativi. Login, recupero, logout, consensi, cancellazione e richieste dell'interessato non vanno esposti come deleghe.

## Stato delle azioni

| ID | Area | Azione | Perimetro | Base iniziale | Vincolo | Stato |
|---|---|---|---|---|---|---|
| fleet.list | Flotta | Consultare elenco e schede | boat | all | operational | Adattatore da implementare |
| fleet.detail | Flotta | Aprire scheda imbarcazione | boat | all | operational | Adattatore da implementare |
| discussion.read | Discussioni | Leggere messaggi correnti | boat | discussion | discussion | Controlli server e pubblico del record collegati; GUI e prova HTTP da completare |
| discussion.history | Discussioni | Consultare lo storico dei messaggi | boat | discussion | discussion | Controlli server e pubblico del record collegati; GUI e prova HTTP da completare |
| discussion.publish | Discussioni | Pubblicare un messaggio | boat | discussion | discussion | Controlli server e pubblico del record collegati; GUI e prova HTTP da completare |
| discussion.reply | Discussioni | Rispondere a un messaggio | boat | discussion | discussion | Controlli server e pubblico del record collegati; GUI e prova HTTP da completare |
| discussion.moderate | Discussioni | Rimuovere un messaggio | boat | discussionAdmin | discussion | Controlli server e pubblico del record collegati; GUI e prova HTTP da completare |
| discussion.mark_read | Discussioni | Registrare la lettura | boat | discussion | discussion | Controlli server e pubblico del record collegati; GUI e prova HTTP da completare |
| discussion.watermark | Discussioni | Ottenere la propria filigrana | own | discussion | discussion | Controlli server e pubblico del record collegati; GUI e prova HTTP da completare |
| discussion.verify_watermark | Discussioni | Verificare la filigrana | global | discussionAdmin | discussion | Controlli server e pubblico del record collegati; GUI e prova HTTP da completare |
| schedule.departures | Orari | Consultare Partenze | global | all | operational | Adattatore da implementare |
| schedule.map | Orari | Consultare Mappa | global | all | operational | Adattatore da implementare |
| schedule.trip_detail | Orari | Consultare dettaglio corsa e avvicendamenti | global | all | operational | Adattatore da implementare |
| schedule.transits | Orari | Consultare Transiti e avvisi | global | all | operational | Adattatore da implementare |
| crew.names | Orari | Consultare equipaggio nominativo | shared | all | — | Adattatore da implementare |
| assignments.read | Assegnazioni | Consultare fasce | global | all | operational | Controlli server e azioni UI collegati; prova HTTP e regressioni da eseguire |
| assignments.assign | Assegnazioni | Assegnare inizialmente una barca | global | admin | operational | Controlli server e azioni UI collegati; prova HTTP e regressioni da eseguire |
| assignments.change | Assegnazioni | Cambiare barca nel turno | global | admin | operational | Controlli server e azioni UI collegati; prova HTTP e regressioni da eseguire |
| assignments.correct | Assegnazioni | Correggere una fascia | global | admin | operational | Controlli server e azioni UI collegati; prova HTTP e regressioni da eseguire |
| assignments.remove | Assegnazioni | Rimuovere una fascia | global | admin | operational | Controlli server e azioni UI collegati; prova HTTP e regressioni da eseguire |
| assignments.copy | Assegnazioni | Copia da ieri | global | admin | operational | Controlli server e azioni UI collegati; prova HTTP e regressioni da eseguire |
| assignments.confirm | Assegnazioni | Confermare turno operativo | global | admin | operational | Controlli server e azioni UI collegati; prova HTTP e regressioni da eseguire |
| assignments.history | Assegnazioni | Consultare lo storico nominativo | global | admin | operational | Controlli server e azioni UI collegati; prova HTTP e regressioni da eseguire |
| weather.read | Meteo lagunare | Consultare valori correnti e fonti | global | all | operational | Middleware collegato; verificare HTTP, client e revoca |
| weather.history | Meteo lagunare | Consultare storico e grafici | global | all | operational | Middleware collegato; verificare HTTP, client e revoca |
| tide.read | Marea | Consultare livello e previsioni | global | all | operational | Controlli server collegati; GUI e prove positive ancora da verificare |
| tide.history | Marea | Consultare storico e grafici | global | all | operational | Controlli server collegati; GUI e prove positive ancora da verificare |
| mose.read | Marea | Consultare MOSE | global | all | operational | Middleware collegato; verificare HTTP, client e revoca |
| ordinances.open | Ordinanze | Aprire la sezione | global | all | — | Middleware collegato; verificare HTTP, client e revoca |
| ordinances.read | Ordinanze | Consultare gli atti acquisiti | global | all | operational | Middleware collegato; verificare HTTP, client e revoca |
| ordinances.history | Ordinanze | Ricercare nell'archivio | global | all | operational | Adattatore da implementare |
| calendar.read | Calendario turni | Consultare il proprio calendario | own | all | calendar | Adattatore da implementare |
| calendar.detail | Calendario turni | Consultare dettaglio turno | own | all | calendar | Adattatore da implementare |
| calendar.history | Calendario turni | Consultare giornate conservate | own | all | calendar | Adattatore da implementare |
| calendar.summary | Calendario turni | Consultare riepiloghi e indennità | own | all | calendar | Adattatore da implementare |
| calendar.insert | Calendario turni | Inserire turno o riposo | own | all | calendar | Adattatore da implementare |
| calendar.edit | Calendario turni | Modificare turno o riposo | own | all | calendar | Adattatore da implementare |
| calendar.series | Calendario turni | Gestire serie di turni | own | all | calendar | Adattatore da implementare |
| calendar.delete | Calendario turni | Eliminare turno o serie | own | all | calendar | Adattatore da implementare |
| catalog.read | Calendario turni | Consultare catalogo e causali | global | all | calendar | Adattatore da implementare |
| catalog.report | Calendario turni | Segnalare turno mancante | own | all | calendar | Adattatore da implementare |
| swaps.board | Cambio turno | Consultare Bacheca della propria qualifica | qualification | swap | swap | Adattatore da implementare |
| swaps.board_extended | Cambio turno | Consultare offerte di altre qualifiche autorizzate | shared | none | swap | Adattatore da implementare |
| swaps.roster | Cambio turno | Consultare Prospetto condiviso | qualification | swap | swap | Adattatore da implementare |
| swaps.practices | Cambio turno | Consultare le proprie pratiche | participant | swap | swap | Adattatore da implementare |
| swaps.history | Cambio turno | Consultare storico delle proprie pratiche | participant | swap | swap | Adattatore da implementare |
| swaps.publish | Cambio turno | Pubblicare un'offerta | own | swap | swap | Adattatore da implementare |
| swaps.edit_offer | Cambio turno | Modificare offerta | own | swap | swap | Adattatore da implementare |
| swaps.direct | Cambio turno | Proporre cambio privato | participant | swap | swap | Adattatore da implementare |
| swaps.reply | Cambio turno | Rispondere a un'offerta | participant | swap | swap | Adattatore da implementare |
| swaps.counter | Cambio turno | Inviare controproposta | participant | swap | swap | Adattatore da implementare |
| swaps.accept | Cambio turno | Accettare o rifiutare proposta | participant | swap | swap | Adattatore da implementare |
| swaps.cancel | Cambio turno | Annullare o ritirare pratica | participant | swap | swap | Adattatore da implementare |
| swaps.draft | Cambio turno | Gestire bozza | own | swap | swap | Adattatore da implementare |
| swaps.mail | Cambio turno | Preparare bozza email | participant | swap | swap | Adattatore da implementare |
| swaps.cc | Cambio turno | Autorizzare copia conoscenza | own | swap | swap | Adattatore da implementare |
| swaps.apply | Cambio turno | Confermare aggiornamento dei calendari | participant | swap | swap | Adattatore da implementare |
| swaps.activity | Cambio turno | Consultare attività delle proprie pratiche | own | swap | swap | Adattatore da implementare |
| swaps.mark_read | Cambio turno | Registrare lettura attività | own | swap | swap | Adattatore da implementare |
| documents.read | Documenti utili | Consultare raccolta pubblicata | document | all | — | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.preview | Documenti utili | Aprire anteprima | document | all | — | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.download | Documenti utili | Scaricare documento | document | all | — | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.hidden | Documenti utili | Consultare documenti nascosti | document | admin | — | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.upload | Documenti utili | Caricare documento | global | admin | administrative | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.edit | Documenti utili | Modificare metadati | document | admin | administrative | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.replace | Documenti utili | Sostituire file | document | admin | administrative | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.publish | Documenti utili | Pubblicare documento | document | admin | administrative | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.hide | Documenti utili | Occultare documento | document | admin | administrative | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.reorder | Documenti utili | Riordinare raccolta | global | admin | administrative | Controlli server collegati; GUI e prove positive ancora da verificare |
| documents.delete | Documenti utili | Rimuovere documento | document | admin | administrative | Controlli server collegati; GUI e prove positive ancora da verificare |
| notifications.read | Notifiche | Consultare notifiche | own | all | — | Adattatore da implementare |
| notifications.mark_read | Notifiche | Segnare notifiche come lette | own | all | — | Adattatore da implementare |
| notifications.open | Notifiche | Aprire contenuto notificato | own | all | — | Adattatore da implementare |
| favorites.read | Preferiti | Consultare preferiti | own | all | — | Adattatore da implementare |
| favorites.write | Preferiti | Aggiungere e rimuovere preferiti | own | all | — | Adattatore da implementare |
| preferences.read | Preferenze | Consultare preferenze | own | all | — | Adattatore da implementare |
| preferences.home | Preferenze | Modificare ordine Home | own | all | — | Adattatore da implementare |
| preferences.theme | Preferenze | Modificare tema | own | all | — | Adattatore da implementare |
| guide.read | Guida all’uso | Consultare Guida all’uso | own | all | — | Adattatore da implementare |
| preferences.colors | Preferenze | Gestire colori memorizzati | own | all | calendar | Adattatore da implementare |
| admin.accounts | Gestione utenti | Consultare account | global | admin | administrative | Adattatore da implementare |
| admin.approve | Gestione utenti | Approvare account | global | admin | administrative | Adattatore da implementare |
| admin.edit | Gestione utenti | Modificare account | global | admin | administrative | Adattatore da implementare |
| admin.reset | Gestione utenti | Disattivare account | global | admin | administrative | Adattatore da implementare |
| admin.delete | Gestione utenti | Eliminare account | global | admin | administrative | Adattatore da implementare |
| admin.reports_read | Gestione utenti | Consultare segnalazioni | global | admin | administrative | Adattatore da implementare |
| admin.reports_review | Gestione utenti | Approvare o rifiutare segnalazioni | global | admin | administrative | Adattatore da implementare |
| admin.reports_csv | Gestione utenti | Esportare CSV dei contributi | global | admin | administrative | Adattatore da implementare |
| admin.usage | Gestione utenti | Consultare dati d’uso | global | admin | administrative | Adattatore da implementare |
| admin.erasures | Gestione utenti | Consultare richieste di cancellazione | global | admin | administrative | Adattatore da implementare |
| admin.backup | Gestione utenti | Scaricare backup cifrato | global | admin | administrative | Adattatore da implementare |

Intestazione colonne: ID, area, azione, perimetro, base iniziale, vincolo, stato. La base iniziale delle voci non integrate è un'ipotesi di migrazione da confrontare con gli endpoint effettivi e non è attivabile.

## Rollback
Non pubblicare questo ramo. Finché nessuna regola operativa è stata pubblicata, il rollback è tornare allo SHA base. Dopo il rilascio definitivo il rollback deve congelare le scritture, ripristinare insieme versione del codice e snapshot coerente del database cifrato con regole, mandati e registro; mai ritornare ai gate legacy ignorando le revoche già attive. Il restore di una regola produce un nuovo evento. Testare la persistenza e l'archivio conflittuale con fixture.

## Prossimi adattatori
Flotta e Discussioni (ACL sul singolo record e tutte le proiezioni), Documenti (operazioni specifiche, bozze, file), Assegnazioni (diff verificato server e storico), Calendario/Cambi (titolarità e invarianti), Notifiche/Guida/Home, amministrazione e revisione client. Nessun pannello di grant è esposto prima di questa integrazione.


### Adattatori Documenti e Marea
Documenti: verifica del manifesto effettivo, dei singoli cambiamenti e della decisione prima del riferimento remoto; lettura nascosti distinta, notifiche filtrate. Una scrittura remota già inviata non può essere annullata da una revoca concorrente: serve collaudare la gestione di tale esito. Marea: proiezione distinta corrente/storico in /api/tide, /api/tide/version e /api/boats/:id. I valori derivati necessari ai transiti restano in Flotta. Client e pannello da integrare.


### Assegnazioni
Il server classifica `add` dalla decorrenza verificata, `correct` e `remove` dal piano. L'operazione finale autorizza all'interno della transazione. La copia e la conferma restano capacità autonome; le azioni scrivibili richiedono la lettura, dichiarata nel catalogo. Lo storico nominativo ha una propria capacità e paginazione server. La lettura delle fasce autorizza anche le proiezioni nelle Partenze e negli avvisi di transito (senza questa lettura non si mostra una valutazione operativa incompleta). L'editor legge i permessi effettivi; restano da collaudare la revoca client, la navigazione paginata nello storico e l'UI su dispositivi diversi.

- Storico Assegnazioni: paginazione e ricerca anche nell'interfaccia, nessun limite rigido alla prima pagina. Aggiunto test con 105 record fittizi. Il cambio di revisione chiude finestre aperte sulla vecchia autorizzazione quando l'elenco viene aggiornato.


### Discussioni: pubblico non modificato
La colonna `audience_json` conserva il pubblico dichiarato C/I dei messaggi precedenti. Il perimetro imbarcazione si applica prima di ricerca, paginazione, citazioni, contatori e notifiche. Il solo `Consenti` non aggiunge una qualifica al pubblico dei messaggi. Le risposte non ampliano il pubblico del record citato. L'estensione del pubblico reale richiede una decisione documentata e un percorso di autorizzazione/consenso specifico ancora da implementare; nessun record reale viene esteso. La lettura richiede esplicitamente la filigrana (scope personale); la concessione non la assegna in silenzio. `discussion_audience_events` registra l'evidenza del nuovo pubblico, necessaria oltre ad `audience_json`: non esiste ancora un comando di estensione in produzione. Il test usa solo record e autorizzazioni fittizi. Gli export personali rimangono un diritto dell'interessato.


## Verifica successiva
Matrice riga per riga: [autorizzazioni-matrice-v138.md](autorizzazioni-matrice-v138.md). La suite 316/316 copre i nuovi scenari Flotta/Preferiti, Discussioni, Assegnazioni e Documenti, oltre alle regressioni esistenti. Non equiparare il totale dei test alla copertura di tutte le capacità.


### Pannello di gestione: primo flusso reale
Interfaccia unica (utente/profilo), resolver condiviso, anteprima pura, registro filtrato e ripristino. Le azioni non ancora verificate end-to-end sono mostrate come non gestibili; la scrittura HTTP del pannello è circoscritta alle Assegnazioni. Nessun rilascio parziale. Restano da verificare lifecycle dei mandati, perimetri specifici e tutte le altre famiglie.


### Calendario: separazione dati e azioni
Per le giornate anteriori alla data civile di Venezia è richiesto `calendar.history`, anche nei riepiloghi e nelle modifiche. Lettura di base: codice/causale, data, colore e serie; dettaglio: orari, note e contatori. I riepiloghi aggregati non contengono note se manca il dettaglio e non contengono codici se manca la lettura. Le scritture sulle serie richiedono anche la capacità dedicata. L'informazione del catalogo e la segnalazione sono distinte; il default della segnalazione riproduce le qualifiche preesistenti. Export dell'interessato e consenso sono indipendenti. Le proiezioni operative dei Cambi devono ancora essere collegate ai permessi specifici della loro finalità. Il pannello gestisce ora anche queste capacità in sviluppo; collaudi dedicati da eseguire.


### Ripresa 7 dicembre 2026 — Calendario e ciclo di vita
Il commit b5fecb245ff8a8da014a64967a2bf70921e6e660 ha superato [318/318 test applicativi](https://github.com/nickg1093/intranet-bis/actions/runs/47807544961) e [browser](https://github.com/nickg1093/intranet-bis/actions/runs/47807544929), con [screenshot](https://github.com/nickg1093/intranet-bis/actions/runs/47807544929/artifacts/16055100304). Revoca/ripristino di dettaglio e storico Calendario in una sessione esistente, note e controlli rimossi; il browser non ha ancora collaudato tutte le scritture, Home e serie.
Ciclo di vita in sviluppo: modificare il proprio profilo di accesso richiede un altro gestore; demozione/reset/eliminazione non possono rimuovere l'ultimo gestore amministrativo con mandato e consenso; reset cancella eccezioni e mandati nella stessa transazione e registra le variazioni. La demozione revoca i mandati, non le eccezioni operative. Un mandato rimosso non è ripristinabile come una normale eccezione. La versione della sessione impedisce che un cookie precedente al reset torni valido dopo riapprovazione; i cookie esistenti prima della migrazione restano validi per gli account non resettati. Non sono ancora implementate attribuzione/revoca autonoma dei mandati, recupero dell'ultimo gestore dopo revoca del consenso o l'intero flusso amministrativo indipendente dal ruolo. Non pubblicare. Verifiche sul nuovo SHA ancora necessarie.


### Cambio turno: primo permesso operativo e vincoli del pubblico
Sul commit ae26b37e5855cc58d7f8ef266cbd00ffa0db62ce sono verdi [318/318 applicativi](https://github.com/nickg1093/intranet-bis/actions/runs/47809422984) e [browser Assegnazioni/Calendario](https://github.com/nickg1093/intranet-bis/actions/runs/47809423024). Il log applicativo contiene SWAP_EDIT_AUTHORIZATION_OK e PERMISSION_ACCOUNT_LIFECYCLE_OK. `swaps.edit_offer` è gestibile dal pannello con ambito personale: apertura editor, anteprima, scrittura/idempotenza e flag editable delle proiezioni interrogano il resolver. La revisione autorizzativa partecipa al timbro opaco Cambio turno. Test HTTP: revoca dopo anteprima, negazione su API e proiezioni, ripristino Eredita con sessione esistente, isolamento di qualifica. Browser specifico Cambi e riavvio del grant restano da verificare. Nessun altro permesso Cambi è dichiarato integrato in questo blocco.
La protezione ultimo gestore è ora per operazione, capacità e perimetro: un mandato parziale non sostituisce un mandato più ampio. Attribuzione e revoca autonoma dei mandati, revoca del consenso del gestore e ripristino cifrato rimangono aperti.
Il consenso Cambio turno 2026-12-05.2 e il consenso Prospetto 2026-12-04.roster.6 limitano espressamente la visibilità ai colleghi verificati aderenti della stessa mansione; le trattative sono riservate ai partecipanti. Non abilitare `swaps.board_extended` sui dati reali con una semplice eccezione amministrativa. Occorrono un pubblico esplicitamente autorizzato e una scelta documentata distinta; i record e i consensi esistenti non vengono modificati. La prova sintetica interqualifica resta da implementare. Nessun merge/deploy parziale.


## Revisione del 7 dicembre: perimetro ridotto
La roadmap delle 91 capacità è superata. Le righe precedenti sono storico, non specifica attuale. Solo sei regole individuali sono ammesse: operatività Assegnazioni, storico amministrativo Assegnazioni, gestione Documenti, accesso Discussioni (pubblico invariato), moderazione Discussioni, segnalazione turni mancanti. Nessun interruttore per dati aperti a tutti, Calendario personale, Cambi, consensi, titolarità o poteri account. I vecchi registri SQLite non vengono cancellati; le vecchie capacità non sono applicabili tramite API. Nessuna regola globale o mandato modificabile. Restano da verificare suite, parità con main e tutti i flussi browser prima del rilascio.

### Perimetro ridotto collaudato
Il candidato 14b63db8f8865f35f3988f22b938466b82dec128 ha superato i workflow applicativo e browser; le sei regole e i vincoli effettivi sono nella nuova matrice. La cronologia precedente documenta una roadmap sostituita, non funzionalità da pubblicare. La Guida è stata aggiornata soltanto dopo le prove positive. Resta obbligatoria la verifica sullo SHA finale prima della release.
