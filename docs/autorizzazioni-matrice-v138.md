# ALI Utility v138 — matrice delle eccezioni individuali

Riferimento: main v137 `d41f1aac66b48757d799c91d7d0704dfbff2732b`. La specifica precedente (91 voci) è superata e resta consultabile nella cronologia Git, ad esempio nel commit `7c87145565c4ec7e6c489a4d955d4b8a6a9ab1f9`. Non è il perimetro di rilascio.

| Sezione | Restrizione v137 | Default | Eccezione individuale |
|---|---|---|---|
| Assegnazioni | Operazioni amministrative | Amministratore | Operatività (`assignments.operations`) |
| Assegnazioni | Registro modifiche riservato | Amministratore | Storico modifiche (`assignments.audit`) |
| Documenti utili | Gestione raccolta, documenti non pubblicati | Amministratore | Gestione raccolta (`documents.manage`) |
| Discussioni | Accesso per qualifica | Comandante, Ispettore | Accesso (`discussion.access`) |
| Discussioni | Rimozione messaggi | Amministratore C/I | Moderazione (`discussion.management`) |
| Calendario | Segnalazione turno mancante | Comandante, Marinaio | Segnalazione turni mancanti (`catalog.contribute`) |

Eredita ripristina il default di ruolo/qualifica; Consenti e Nega sono eccezioni del singolo account, senza regole globali o mandati. Il pannello è accessibile agli amministratori già autorizzati; modifica dei propri permessi esclusa. Le operazioni restano vincolate ai consensi, alla titolarità e al pubblico dei dati: nessuna estensione del pubblico C/I delle discussioni e nessun cambio interqualifica. La moderazione richiede l'accesso e un messaggio consultabile. Per i Documenti la scrittura richiede la presa visione amministrativa. Il controllo della filigrana rimane riservato come in v137. Le sezioni aperte a tutti e i Cambi non hanno eccezioni. Il codice dei Cambi, Ordinanze, meteo, marea, preferiti, calendario personale e altre aree fuori perimetro resta quello di main, salvo gli agganci UI strettamente necessari.

**Conservazione:** tabelle, eventi e regole storiche rimangono nel database; le vecchie capacità non sono applicabili dalle API. Il reset account invalida i cookie precedenti e revoca le eccezioni con registrazione. Registro delle modifiche con attore, data e modalità precedente/successiva.

**Verifica:** sul candidato `14b63db8f8865f35f3988f22b938466b82dec128`, [applicazione](https://github.com/nickg1093/intranet-bis/actions/runs/47817551496), [browser tutte le sei regole](https://github.com/nickg1093/intranet-bis/actions/runs/47817551546), [screenshot](https://github.com/nickg1093/intranet-bis/actions/runs/47817551546/artifacts/16058222070). Verificati default dei sei profili, grant/deny/inherit, API reali, revoca in sessione, pubblico e pratica interqualifica, persistenza dopo riavvio, responsive. La Guida viene aggiornata dopo questa verifica e richiede una nuova suite sul candidato finale.
