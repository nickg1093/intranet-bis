# GTFS: continuità v143

Il recupero su Render usa gli stessi planner stagionali e flotta di Actions. Legge le risorse dal main fissato all'inizio, prepara una copia temporanea, scrive solo oggetti immutabili e manifest sul ramo seasonal-data, con aggiornamento fast-forward e confronto delle revisioni. Mai sovrascrivere una pubblicazione concorrente; nessuna modifica al ramo cifrato o al main. Il lettore verifica gli hash e installa senza deploy. Il monitor controlla ogni trenta minuti; se manca una verifica confermata, il recupero può riprovare dopo un'ora. Vicino a scadenza controlla anche dopo tre ore da un recupero riuscito. L'attivazione dipende dalla disponibilità del servizio Render. Il limite memoria/dimensione del recupero su Render è intenzionalmente prudente; per archivi grandi usare Actions. La pubblicazione richiede ancora GitHub API raggiungibile. Non aggira rollback/pausa.

Gestione utenti → Strumenti di servizio → Aggiornamento GTFS permette una verifica diretta; conferma e stato inline, oppure caricamento ZIP con verifica preventiva. Per uno ZIP locale di provenienza verificata, creare il ramo gtfs-inbox, caricare alilaguna.zip nella radice, copiare lo SHA del commit, eseguire il workflow Aggiorna GTFS Alilaguna sul main con action import e import_commit. È un commit di input, non una modifica del codice né un deploy. Nessun utilizzo automatico persistente dello ZIP manuale. Un conflitto di date richiede l'approvazione già prevista. L'operatore deve verificare la provenienza ufficiale prima di importare.

Test in isolamento; non eseguire una pubblicazione sintetica sul ramo stagionale reale.

Importazione dall’app: selezionare un ZIP ufficiale (max 5 MB), verificare il riepilogo, confermare la provenienza e pubblicare entro dieci minuti. Il file verificato è temporaneo, vincolato all’admin, all’hash e alle revisioni main/seasonal-data; dopo un cambio concorrente occorre ripetere la verifica. Nessuna pubblicazione nella fase di anteprima; nessun upload di file su main. La fonte del file manuale è attestata dall’operatore, non autenticata crittograficamente. I conflitti di decorrenza non sono approvati automaticamente. Il registro dell'ultima operazione contiene l'hash del file e l'admin. Una sessione scaduta non autorizza una nuova operazione.

## Procedura pratica

1. Aprire Gestione utenti → Strumenti di servizio → Aggiornamento GTFS. Verifica aggiornamenti controlla la fonte ufficiale https://alilaguna.it/attuale/alilaguna.zip e i CSV.
2. Per l’importazione manuale usare Seleziona ZIP, poi Verifica file. Il riepilogo indica date, corse, fermate, linee, esito CSV e periodi selezionati. Un file non valido non modifica nulla.
3. Se consentito, premere Importa GTFS e confermare la provenienza ufficiale. Annulla scarta il file temporaneo. Dopo dieci minuti o un cambio concorrente occorre rifare la verifica.
4. Controllare l’esito. I dati pubblicati vengono consumati senza commit su main né deploy. Il ramo dati riceve un commit automatico solo se cambia il contenuto.
5. Se manca il nuovo prospetto operativo, aggiornare i CSV seguendo [LEGGIMI-TURNI.md](resources/LEGGIMI-TURNI.md). L’assenza di associazioni non deve produrre assegnazioni inventate.

Il controllo di scadenza avvisa a 30, 15, 7 e 1 giorno dalla fine della copertura contigua verificata. Render non sostituisce GitHub come archivio persistente: in caso di guasto contemporaneo si conserva l’ultimo dato disponibile. Le risorse del piano Free e il primo vero passaggio stagionale restano da verificare in produzione.
