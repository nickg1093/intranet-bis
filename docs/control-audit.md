# Audit controlli v144

Obiettivo: mantenere la grafica proprietaria e le stesse regole lato client e server. Test in fixture locale, mai in produzione.

- Date: GG/MM/AAAA, conversione ISO per API, pulsante calendario SVG.
- Ora e durata: HH:MM, tastiera numerica con separatore automatico, pannello ore/minuti. Ore retribuite in calendario facoltative (automatiche se vuote); segnalazione e cambio manuale richiedono durata esplicita.
- Validità segnalazioni e approvazioni: entrambi gli estremi facoltativi, stesso significato dei CSV. Mantiene controllo sovrapposizioni e pratiche di cambio attive.
- Menu: usare choice-picker condiviso, mantenere required, sincronizzare stato e opzioni. Campi colore e segmenti hanno i loro componenti specifici. Nessun popup select nativo per i menu visibili.
- Errori di vincolo: presentazione inline accessibile. Gli errori di dominio rimangono gestiti dai rispettivi motori.
- Strumenti di servizio: stessa geometria e SVG dello sprite, pannelli espandibili. Il browser/sistema operativo mantiene tastiera, selezione file, autorizzazioni e download nativi per ragioni di sicurezza.
- Audit dedicato: inventario degli stati raggiunti e controlli, prova compilazione, pannelli, screenshot, percorso calendario → segnalazione → approvazione, viewport 320/390/430/1280. Consultare anche tutti i workflow di regressione esistenti. Non dichiarare esaustività se uno stato non è stato raggiunto o una prova non è conclusa.

La suite browser registra le dimensioni, la presenza di SVG, il tipo effettivo e l'obbligatorietà dei campi. I test su più viewport riapplicano il tema e l'ingrandimento anche dopo la navigazione. Ogni scenario funzionale indipendente conserva il proprio esito; un errore non deve nascondere le altre aree. Il report distingue inventario dei comandi e interazioni effettivamente svolte.

La verifica del calendario include la riapertura di un turno già memorizzato, il ricalcolo dopo una modifica dell’orario, il mantenimento della riduzione delle ore retribuite, la conferma della modifica e l’annullamento di una cancellazione più ampia. Le durate precompilate nel campo usano sempre due cifre per le ore, anche se il riepilogo usa una notazione più sintetica.

I menu dello storico meteo sono creati dinamicamente: anche misura, stazione e intervallo usano il componente proprietario. I menu avanzati dei cambi e del prospetto non hanno più una seconda implementazione separata. Il collaudo attende esplicitamente le opzioni effettivamente caricate prima di censire i campi asincroni.

- L'obbligatorietà delle assegnazioni segue l'operazione: imbarcazione per aggiunta/correzione, partenza per aggiunta da partenza, fascia per correzione/rimozione. Il campo ora è richiesto solo per aggiunta da orario. I controlli nascosti non bloccano le altre operazioni.
- Il collaudo aggiunge personalizzazione home, riepilogo calendario, pannelli profilo, filtri ed estratti ordinanze, tutti i dialoghi marea e le modalità di assegnazione. Le azioni disponibili dipendono dai dati del fixture e dal ruolo; le azioni native del sistema (file, installazione, condivisione) non vengono dichiarate collaudate fisicamente.

## Consolidamento v144

- Unificato l'import di machine-assignments-ui tra app e Orari; aggiunto controllo di regressione statico. Il test browser conserva tutte le verifiche di concessione e revoca.
- Log Render: messaggi ripetitivi delle fonti raggruppati e limitati; nessuna modifica a cache, validità, origine o regole di accesso delle fonti.
- Arresto: prima del salvataggio finale si attende anche il completamento delle richieste HTTP. In caso di conflitto confermato, arresto dell'istanza obsoleta senza consolidare l'archivio non autorevole, con limite di attesa sulle connessioni residue. Il ripristino resta quello esistente; nessun tentativo di aggirare il controllo di versione.
- CSV e storico preservati dal main di base. La pubblicazione richiede tutti i controlli verdi sul commit consolidato.
