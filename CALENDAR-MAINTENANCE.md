# Calendario e gestione dei nuovi utenti

## Approvazioni
Gestione utenti contiene due schede: Da approvare e Utenti. La prima contiene solo account attivi con OTP verificato e accesso ancora da approvare. Prima di Approva accesso, verificare identità, qualifica, gruppo e livello di accesso. Nessun nuovo privilegio viene assegnato da questa modifica del software. Contatori e liste si aggiornano automaticamente, preservando le bozze delle altre righe.

## Promemoria
I soli avvisi facoltativi iniziali e delle Discussioni hanno Non mostrare più. La preferenza è personale, sul database cifrato, e vale sui dispositivi dopo un nuovo caricamento dell’app. Area personale > Ripristina promemoria la azzera. Una nuova versione del promemoria lo ripresenta. Consensi privacy, informative aggiornate e conferme delle operazioni restano indipendenti. L’esportazione personale include le preferenze.

## Ripetizioni
Nel riepilogo prima del salvataggio, lasciare vuoto l’intervallo per una sola data; inserire un numero per ripetere lavoro, riposo, ferie o assenza generica. Gli esempi si aggiornano dalle date realmente inserite: dal 22/11/2026 ogni 4 giorni produce 22/11, 26/11, 30/11 e 04/12. La data finale è inclusa solo se appartiene alla sequenza. Senza scadenza materializza solo i periodi consultati. L’icona con due frecce indica una serie, anche preesistente. L’anteprima spiega la scelta Solo questo turno / Questo e i successivi della serie. Le note private compaiono nell’anteprima e nei dettagli giornalieri delle voci del riepilogo mensile.

## Cambio di turnazione
Mantenere versioni temporali del catalogo nei CSV, senza sovrascrivere i vecchi periodi; aggiornare insieme catalogo e corse e lanciare npm run shifts:check prima della pubblicazione. La spunta Usa il prospetto valido per ciascuna data applica il catalogo quando viene creata una nuova occorrenza. I record già materializzati rimangono salvati: il solo deploy di un CSV non li ricalcola. Per aggiornare una serie esistente, scegliere Modifica e l’ambito corretto, controllando il riepilogo. Senza spunta gli orari personali restano fissi, anche senza codice o GTFS.

La manutenzione strutturale avviene soltanto nei tre CSV: shift-catalog.csv, shift-trips.csv e shift-allowances.csv. Sono disponibili periodi aperti e versioni storiche; GitHub Actions valida automaticamente periodi, corse e indennità. Non sono previsti importatori OCR/IA né pannelli di modifica dei prospetti. Vedi resources/LEGGIMI-TURNI.md.

## Verifica
Usare npm test (precaricamento dell’ambiente isolato obbligatorio). I test non aprono il database degli utenti e non inviano snapshot al ramo dati. Il calcolo ordinario di 390 minuti e tutte le formule restano invariati.

## Revisione 1.1.0

Calendario e Riepilogo restano due tab; l'inserimento è un pulsante separato.
Il cambio causale normalizza l'adattamento al catalogo sia nel client sia nel
server. Mancato riposo mantiene orari e durata, senza adattamento automatico.
Le modifiche singole diventano eccezioni distaccate dalla serie. Le operazioni
per codice sono esplicite e coprono anche altre serie dello stesso codice;
quelle per serie conservano le eccezioni. Nessuna data viene rigenerata dopo
spostamento o eliminazione. In assenza del prospetto per una futura occorrenza
non vengono inventati orari: il calendario segnala le date non materializzate.

Le preferenze dei colori vengono salvate per account solo dopo una modifica
valida, senza cambiare retroattivamente i turni. Gestione e ripristino sono
nell'area personale; revoca ed esportazione calendario le comprendono.
Dettagli e collaudo: `docs/revision-organic-2026-11-24.md`.
