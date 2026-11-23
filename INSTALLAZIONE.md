# Intranet imbarcazioni: installazione e persistenza

## Aggiornamento del 19/11/2026

Dopo l'OTP le nuove registrazioni richiedono approvazione e qualifica amministrativa. I messaggi per imbarcazione sostituiscono le categorie: solo comandanti e ispettori possono leggerli e scriverli. La cronologia precedente viene importata una sola volta.

Salva turno apre un riepilogo con ripetizione anche senza scadenza. Le serie senza scadenza generano solo i periodi consultati; in assenza di un prospetto futuro mantengono l'orario inserito. La data finale suggerita segue il prospetto valido. Colore e note sono personali. Modifica ed eliminazione distinguono singola occorrenza e successive della serie.

La pagina pubblica `/legal.html` contiene informativa, avvertenze e crediti. Restano da documentare basi giuridiche, conservazione delle copie GitHub, accordi con fornitori e condizioni dell'articolo 9 per le causali relative alla salute. Una pagina web non può impedire screenshot e ispezione del codice ricevuto: le protezioni effettive sono sul server.

## Semplice gestione manuale dei prospetti

**Compila e pubblica soltanto i CSV necessari**, mantenendo le versioni storiche e senza modificare JavaScript. I controlli sono automatici a ogni push GitHub, anche su rami secondari. Le assegnazioni quotidiane delle barche restano sulla PWA. Leggi [la guida rapida dei CSV](resources/LEGGIMI-TURNI.md).

## Aggiornare rapidamente GTFS e turni

Quando Alilaguna comunica un nuovo archivio, dalla cartella `main` esegui `npm run gtfs:prepare -- "C:\percorso\nuovo-gtfs.zip"`. Senza percorso, `npm run gtfs:prepare` scarica lo ZIP corrente. Il comando lascia invariati i dati in uso e crea `.gtfs-review` con:

- `rapporto.md`: validità, numero corse, ID cambiati e associazioni da rivedere;
- `corse.csv`: corse con linea, fermate, orari, turno personale e turno macchina;
- `shift-trips.csv`: proposta modificabile delle associazioni;
- `alilaguna.json`: nuovo feed normalizzato.

Se cambiano orari o turni, aggiorna i periodi in `resources/shift-catalog.csv` e correggi `.gtfs-review/shift-trips.csv`. Una riga di quest'ultimo collega turno personale, corsa, tratto e date; la colonna `turno_macchina` nel catalogo collega la barca alle corse. Solo gli ID con stessa linea, sequenza fermate e orari vengono proposti automaticamente. Per le altre righe serve revisione umana.

Dopo la verifica, `npm run gtfs:apply` attiva feed e associazioni insieme, esegue convalida e test, e ripristina i file precedenti se un controllo fallisce. Se il rapporto indicava righe dubbie e le hai corrette manualmente, usa `npm run gtfs:apply -- --accept-reviewed`. Controlla in locale mappa, elenco e avvisi di transito prima di pubblicare su GitHub. `.gtfs-review` non viene pubblicata. L'aggiornamento settimanale esistente segnala un nuovo feed ma non lo attiva automaticamente: serve la revisione delle associazioni.

## Avvio locale

Requisiti: Node.js 26 e npm 12. Dalla cartella del progetto:

```powershell
node --version
npm --version
npm ci
npm start
```

Aprire http://localhost:3000. Per aggiornare manualmente il GTFS Alilaguna eseguire `npm run gtfs:update`. Nella struttura locale attuale il database è in `../data/app.db` (una cartella sopra `main`); `.env`, `data` e `node_modules` sono esclusi da Git. Senza credenziali GitHub, la modalità locale usa solo SQLite locale.

### Imbarcazioni

`resources/boats.csv` contiene le imbarcazioni e i valori aggiornati localmente. Il separatore è il punto e virgola. Sono obbligatori `nome` e `portata_passeggeri`; le colonne `equipaggio`, `targa`, `tronchetto`, `scomenzera` e `guglie` sono facoltative. Le ultime tre indicano soglie di marea in centimetri; sono accettati anche i nomi `soglia_tronchetto_cm`, `soglia_scomenzera_cm` e `soglia_guglie_cm`. Vedi `resources/boats.example.csv`. Una soglia vuota produce «dato non disponibile», mai «transito consentito». Il CSV viene importato all'avvio; a parità di dati non modifica il database cifrato. Dopo una modifica, riavviare in locale o distribuire su Render. Le righe vuote e quelle che iniziano con `#` vengono ignorate; nomi e targhe compilate devono essere univoci.

### Maree e corse

Le misure e gli estremali di previsione vengono letti dagli endpoint JSON ufficiali `livello.json` e `previsione.json` del Centro Maree, provando entrambi gli host ufficiali `dati.venezia.it` e `www.dati.venezia.it` e verificando contenuto e data. La misura viene convertita da metri a centimetri; le previsioni sono espresse in centimetri. Il server recupera in background la tabella ufficiale delle ultime 24 ore e, in alternativa, il CSV semestrale di Punta Salute. Le osservazioni e l'ultimo bollettino valido sono inclusi nell'archivio cifrato: dopo un riavvio, una misura archiviata recente (massimo 15 minuti) può sostituire temporaneamente il feed e un bollettino con estremi futuri può essere utilizzato fino a 72 ore dall'emissione, con indicazione esplicita nell'interfaccia. Se Render Free è rimasto sospeso e la cronologia ufficiale non è accessibile, le misure mancanti delle sei ore precedenti restano vuote. Il grafico mostra le sei ore passate e le 18 successive, senza scorrimento orizzontale; tocco, trascinamento o tasti freccia spostano il mirino. Sopra il grafico sono indicati i quattro prossimi estremi. La curva futura interpola gli estremali pubblicati e tutti i livelli visualizzati sono arrotondati a centimetri interi. Se nessuna misura recente è disponibile, il transito non viene dichiarato consentito.

La pagina iniziale contiene Marea, Flotta, Orari e Turni. Si entra toccando un pannello e si torna con **Indietro** o con il comando Indietro del browser/telefono. Turni apre il calendario personale. In Marea si cerca un'imbarcazione e si controllano le soglie di Tronchetto, Scomenzera e Guglie ora e nelle prossime due ore. La Flotta contiene la scheda imbarcazione e i messaggi delle imbarcazioni; la home mostra numero di imbarcazioni, totale messaggi e ultimo messaggio solo agli utenti autorizzati. Le schede visibili si aggiornano automaticamente ogni minuto. Finché le soglie nel CSV sono vuote, non viene emessa una valutazione di transitabilità. La marea mostra anche la tendenza: velocità in cm/h ricavata dalle misure degli ultimi 45 minuti se ci sono almeno tre punti su 15 minuti; quando manca storia sufficiente indica soltanto la direzione suggerita dal prossimo estremo, senza inventare una velocità. Il pannello Orari della home riassume gli avvisi di Tronchetto e Guglie e indica il primo turno macchina e il personale interessato.

Il MOSE è letto dalla tabella «Bocche di porto · Barriere · Stato» della [pagina ufficiale dell'Autorità per la Laguna](https://www.autoritalaguna.it/operativita-m-o-s-e/). La dashboard mostra lo stato complessivo; la vista Marea offre i dettagli delle quattro barriere e l'eventuale sollevamento programmato. Una cache condivisa sul server limita le letture della pagina a una ogni 10 minuti quando le paratoie sono in recesso, o ogni 4 minuti se sono in movimento; dopo un errore riprova dopo 5 minuti. Il browser chiede soltanto il breve riepilogo dell'app, non la pagina dell'Autorità. Se il dato ha più di 45 minuti, l'interfaccia lo segnala come non aggiornato e non usa un semaforo di stato attuale.

Il GTFS è organizzato per `trip_id`. Nella sezione Orari, la vista Mappa mostra posizioni simulate in base agli orari programmati; non sono posizioni GPS reali. Le shape generali sono nascoste: si evidenzia solo la corsa scelta. Il pallino della mappa e quello della rail si aggiornano ogni 10 secondi; quando si apre la rail il pallino selezionato resta visibile sulla mappa. Nella rail sono indicati solo nome della fermata e orario; le fermate percorse hanno una spunta. I nomi troppo lunghi scorrono orizzontalmente avanti e indietro, salvo la preferenza di sistema per la riduzione del movimento. La vista Elenco raggruppa le corse per destinazione. Scegliendo un turno macchina, mostra la sequenza cronologica e distingue le corse GTFS dai collegamenti fra capolinea diversi che non sono dichiarati nel feed: per questi ultimi indica soltanto un intervallo possibile. La ricerca di fermata offre suggerimenti come la ricerca imbarcazioni e raggruppa i transiti per direzione. Si mostrano solo gli orari di partenza delle fermate ordinarie e l'arrivo al capolinea finale; tutti sono in ore e minuti. Mappa e geometrie si caricano soltanto quando si apre la vista Mappa. Le mattonelle OpenStreetMap vengono richieste direttamente dal browser e mostrano l'attribuzione; i limiti della mappa sono ricavati dalle coordinate delle fermate e lo zoom è limitato. Per aggiornare il feed eseguire `npm run gtfs:update`.

Il controllo transiti ricostruisce prima la sequenza delle corse di ogni turno macchina nella data di servizio, anche oltre mezzanotte. Sulla linea Blu, quando un cambio di personale fornisce due codici macchina possibili, sceglie quello compatibile con gli orari e con la continuità della fermata precedente e successiva: non attribuisce due corse contemporanee alla stessa barca. Se non esiste una scelta compatibile, la macchina resta da verificare. Valuta poi le corse programmate Ferrovia–Tronchetto e i passaggi alle Guglie nei due sensi. Se una corsa parte da Ferrovia senza arrivo precedente nello stesso turno, o termina lì senza successiva partenza, aggiunge un trasferimento a vuoto stimato. Per Guglie verifica anche se due corse Arancio dello stesso turno terminano e iniziano su lati opposti senza una corsa dichiarata in mezzo: l'intero intervallo tra le corse è una finestra stimata, non un orario esatto di attraversamento. Se restano corse simultanee con lo stesso codice macchina, non inventa trasferimenti a vuoto. Una soglia assente produce «da verificare»; gli avvisi non sostituiscono una misura o un'autorizzazione operativa.

Eseguire i controlli automatici con `npm test`.

## Controlli operativi

Nell'area amministratore, **Scarica backup cifrato** salva una copia dell'archivio attuale. Conservarla separatamente dalla chiave `DATA_ENCRYPTION_KEY`: senza la chiave il file non può essere ripristinato. Per provare il ripristino senza toccare il database attivo, eseguire `npm run backup:verify` con `GITHUB_DATA_REPO=nickg1093/intranet-bis` configurato, oppure `npm run backup:verify -- percorso-del-file.enc`. Il comando decifra in una cartella temporanea, controlla integrità e tabelle SQLite e cancella la copia temporanea. Non stampa account o segnalazioni.

Lo stesso pannello mostra le risposte e i byte trasferiti **dal riavvio**. È una misura parziale: per il limite mensile usare i contatori di Render, che includono gli altri servizi del proprio account. I riepiloghi della dashboard si aggiornano soltanto quando sono visibili, limitando le richieste. I dati marea continuano a essere verificati ogni minuto. Marea, MOSE e GTFS mostrano uno stato di disponibilità e validità; un dato non recente non è indicato come attuale.

Il pulsante con il punto interrogativo apre una guida rapida delle sezioni. Il pulsante di installazione appare se l'app non è già installata; quando il browser non offre l'installazione diretta, mostra le istruzioni per il dispositivo. Il workflow `quality.yml` esegue test applicativi e convalida dei prospetti su GitHub. Lo script locale di pubblicazione interrompe il push se uno di questi controlli fallisce.

I log Render con `Deploying`, avvio della nuova istanza e successivo `SIGTERM` della precedente descrivono un normale cambio di versione. La fonte HTML della cronologia Centro Maree talvolta restituisce una pagina senza tabella ai server Render: dopo una risposta non valida l'app attende sei ore prima di riprovarla, conserva le misure già archiviate e continua a leggere il JSON ufficiale per il livello attuale. Il CSV storico viene ritentato separatamente ogni sei ore.

## Persistenza cifrata su GitHub

In produzione il database SQLite viene ripristinato dal branch privato `intranet-encrypted-data`, cifrato con AES-256-GCM, compresso e caricato come `state/database.enc`. Il server attende il commit prima di confermare una scrittura all'utente; se GitHub non è raggiungibile risponde 503. Il file ha un limite di 25 MiB.

La cartella `C:\Users\Nickg\Desktop\Intranet-BIS\data` è intenzionalmente separata da `main`: conserva account, messaggi, calendari e preferiti nei test locali quando si aggiorna il codice. In produzione il disco di Render è temporaneo e l'archivio cifrato nel branch dati è la fonte persistente. Non copiare il database locale sul branch del codice.

La memoria del browser conserva mappa e orari soltanto durante la sessione aperta; turni personali, account e segnalazioni restano nel database cifrato e sono disponibili dopo il login da qualsiasi dispositivo. La dashboard mostra i turni di oggi e domani, anche per Riposo, Ferie e le altre assenze. Mentre la pagina è attiva la sessione viene rinnovata e i riepiloghi si aggiornano ogni minuto; al ritorno da una scheda sospesa viene eseguito un nuovo controllo. Dopo un lungo periodo senza connessione, una sessione già scaduta richiede nuovamente il login. Il controllo della marea passa ogni minuto da una risposta breve e scarica la curva completa quando misura, previsione o storia osservata cambiano. L'elenco imbarcazioni trasferisce solo dati stabili e viene aggiornato a intervalli più lunghi; mappa e GTFS si caricano quando si apre Orari. Queste scelte riducono RAM e banda, ma i 5 GB mensili sono **condivisi da tutti i servizi dello stesso account Render**: controllare il consumo reale in Billing → Monthly Included Usage, soprattutto se aumentano utenti o servizi. Il piano Free può riavviare il processo; la persistenza non dipende dalla RAM né dal disco temporaneo di Render.

La precedente procedura per categorie è stata sostituita da messaggi liberi per imbarcazione. I vecchi interventi sono importati una volta nella cronologia dei messaggi; le tabelle originali restano nel database come storico. Solo gli account approvati con qualifica **Comandante** o **Ispettore** possono leggere e scrivere: la qualifica **Marinaio** non accede neppure se l'account ha livello amministratore. Gli amministratori autorizzati possono rimuovere un messaggio dalla vista, conservando una traccia. Il primo amministratore è la matricola **745**, promossa all'avvio solo se l'account è già verificato; la promozione viene registrata una volta nel database. Dopo l'OTP, le nuove registrazioni restano in attesa finché un amministratore assegna la qualifica e approva l'accesso. Il pulsante Gestione utenti mostra il numero di richieste in attesa. Il reset richiede una nuova registrazione e una nuova approvazione. Registrazione e cambio password richiedono da 8 a 128 caratteri, almeno una maiuscola e un carattere speciale. Ogni campo password dispone del comando Mostra/Nascondi.

Il token deve essere un fine-grained PAT limitato a `nickg1093/intranet-bis`, permesso `Contents: Read and write`. Generare una chiave dati da 32 byte con:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Conservarne una copia offline: senza la chiave, i backup non si possono decifrare. Non committare token, chiave, `.env` o il database locale. Ogni modifica crea uno snapshot cifrato e un commit; la cronologia cresce. GitHub non è un database transazionale: la modalità è adatta a un singolo processo e volumi contenuti, non a più istanze o picchi di scritture simultanee. Cinquanta account con attività sporadica non equivalgono a cinquanta modifiche contemporanee; controllare dimensioni, frequenza e limiti API prima di un uso intenso.

## Render

Il Blueprint `render.yaml` configura il piano Free, senza PostgreSQL né disco persistente. Il codice e i dati cifrati restano su GitHub. Inserire nel pannello Render questi segreti:

- `GITHUB_TOKEN`: PAT GitHub limitato al repository e a Contents;
- `DATA_ENCRYPTION_KEY`: chiave Base64 generata sopra;
- `GMAIL_BRIDGE_URL`: URL della Web App Apps Script descritta sotto;
- `GMAIL_BRIDGE_SECRET`: chiave casuale generata e conservata nelle proprietà dello script.

Il JWT di produzione deriva dalla chiave dati. Render Free può sospendere il servizio dopo 15 minuti senza traffico, riavviarlo in qualsiasi momento e cancellare i file locali ai riavvii o deploy. Il workflow GitHub `keepalive.yml` riduce le sospensioni per inattività ma non garantisce disponibilità continua. Render assegna 750 ore mensili di istanza Free **all'intero workspace**: con altri servizi Free tenuti accesi nello stesso workspace la quota può esaurirsi prima del mese. Il servizio ha una sola istanza e il piano non supporta scalabilità orizzontale. Controllare in Render sia ore di istanza sia banda mensile condivisa e il consumo GitHub Actions; prezzi e quote possono cambiare.

## OTP con Gmail su Render Free

Render Free blocca le connessioni SMTP sulle porte standard. La password per app e SMTP possono funzionare sul PC ma non dal servizio Render. Per mantenere Gmail senza un provider email aggiuntivo, il progetto include `google-apps-script/gmail-otp-bridge.gs`: Render chiama lo script via HTTPS e lo script invia la mail dal tuo account.

1. Accedi a [script.google.com](https://script.google.com) con `progettirender@gmail.com` e crea un nuovo progetto.
2. Sostituisci il contenuto di `Code.gs` con `google-apps-script/gmail-otp-bridge.gs` e, in **Impostazioni progetto**, abilita la visualizzazione del file manifest `appsscript.json`; sostituiscilo con quello incluso nel progetto.
3. Seleziona ed esegui `generateBridgeSecret`. Autorizza l'invio email. Copia il valore registrato nell'esecuzione e conservalo: non va committato né inviato in chat.
4. Da **Distribuisci → Nuova distribuzione → App web**, imposta **Esegui come: Me** e accesso **Chiunque**. Distribuisci e copia l'URL che termina in `/exec`.
5. In Render → servizio → **Environment**, imposta `GMAIL_BRIDGE_URL` con l'URL `/exec` e `GMAIL_BRIDGE_SECRET` con il valore generato. Salva e attendi il deploy.
6. Prova una nuova registrazione con un indirizzo controllato. Se cambi il codice Apps Script, crea una nuova versione della distribuzione.

Lo script non registra email o codici OTP nei log. Il segreto è una credenziale: chi può leggere o modificare il progetto Google potrebbe accedervi. Apps Script e Gmail personale hanno quote giornaliere di invio definite da Google; controllale nel pannello del tuo account. In locale puoi continuare a usare SMTP con `.env` oppure simulare le email senza credenziali. Non usare una password Google normale.

Il CSV viene letto **solo all'avvio**. La riga ripetuta nei log insieme a `Running node src/server.js` e `SIGTERM` indica quindi nuovi avvii di Render, non un caricamento periodico del CSV. Il workflow keep-alive tenta fino a quattro richieste quando Render restituisce un errore temporaneo. La risposta `/healthz` include nell'intestazione `X-Deploy-Commit` le prime 12 cifre del commit GitHub effettivamente in esecuzione; questo permette di verificare un aggiornamento. Il ping interno funziona soltanto mentre il processo è vivo; il workflow GitHub e l'eventuale trigger Apps Script sono i controlli esterni. Anche con questi controlli Render Free può riavviare il servizio e non garantisce disponibilità continua.

Per un secondo ping con l'account Google già usato per gli OTP, aggiornare `Code.gs` e `appsscript.json` con i file in `google-apps-script`, poi eseguire una volta `installKeepAliveTrigger` dall'editor Apps Script e autorizzare le nuove richieste. La funzione crea un solo trigger ogni 10 minuti e chiama `/healthz` via HTTPS; non serve modificare le variabili Render. Verificare nella sezione **Attivatori** di Apps Script che il trigger `keepRenderAwake` sia presente. Gli orari dei trigger possono variare e Render Free può riavviare il servizio in qualsiasi momento.

## Sicurezza

Pagine e API riservate richiedono autenticazione; la verifica di approvazione e qualifica avviene sul server a ogni richiesta. Sono presenti una politica CSP, intestazioni di sicurezza e risposte riservate non memorizzabili in cache. Il codice dell'interfaccia, una volta inviato al browser di un utente autorizzato, è ispezionabile con DevTools. Nessuna pagina web può impedire con certezza screenshot, fotografie, selezione del testo o copie; bloccare queste ultime renderebbe l'app meno accessibile senza proteggere i dati. Credenziali e chiavi rimangono sul server. Conservare una copia offline della chiave e predisporre il recupero dell'archivio cifrato.

In **Gestione utenti**, ogni account ha qualifica (Marinaio, Comandante o Ispettore) e livello distinto (Utente o Amministratore). Dopo l'OTP il nuovo account resta in attesa: l'amministratore vede il numero di richieste, sceglie la qualifica e conferma l'accesso. I marinai non leggono né scrivono i messaggi delle imbarcazioni, anche se amministratori; comandanti e ispettori approvati possono leggere e pubblicare. Un amministratore con qualifica idonea può nascondere messaggi dalla vista; il database conserva una traccia. Il reset disattiva l'accesso e richiede una nuova verifica OTP e approvazione. La pagina `/legal.html` espone informativa, avvertenze e crediti anche prima del login. L'identità del titolare, le basi giuridiche, i rapporti con i fornitori, la conservazione delle copie cifrate e l'uso delle causali di salute nel calendario devono essere valutati professionalmente prima di estendere l'uso a più dipendenti.

## Calendario personale turni

### Assegnazione giornaliera delle imbarcazioni

Apri **Orari → Barche assegnate ai turni macchina**. La data indica il **giorno di servizio**: una corsa con orario GTFS oltre 24:00 mantiene l'assegnazione del giorno precedente. Puoi scegliere anche la data di domani e salvare in anticipo. Ogni account registrato vede le assegnazioni; un amministratore sceglie turno macchina e barca, salva o rimuove l'assegnazione. Il nome di chi ha effettuato l'ultima modifica resta visibile. Le assegnazioni sono nel database cifrato persistente, non nel CSV e non nella memoria temporanea del browser.

La macchina resta associata alla corsa anche quando cambia il personale: si usa il primo turno macchina con il prefisso della linea della corsa (LA per Arancio, LB per Blu). Un turno personale Arancio, come LAA2, può quindi operare su una corsa Blu senza attribuirle la macchina LAA0. Nel filtro **Linea**, le opzioni per macchina e personale sono limitate alle corse di quella linea; un turno personale può apparire su entrambe se copre davvero entrambe. La pagina Orari è divisa in **Transiti, Mappa, Elenco e Barche**. Gli avvisi compaiono nelle **tre ore precedenti** al passaggio interessato e sono ordinati per ora e raggruppati per data di servizio. Il controllo confronta le soglie Tronchetto e Guglie della barca con la marea osservata e prevista. Comprende anche il passaggio a vuoto quando la sequenza del turno macchina lo richiede: il GTFS non ne fornisce l'orario, perciò l'app mostra una **finestra stimata di 14 minuti** (circa 9 minuti di percorrenza più 5 minuti di margine). Se barca, soglia o previsione mancano, lo stato resta da verificare; l'app distingue una barca non assegnata da una barca assegnata senza soglia nel CSV. Gli avvisi sono indicativi e non sostituiscono le procedure operative aziendali.
Ogni utente vede e modifica soltanto i propri turni. `resources/shift-catalog.csv` contiene il prospetto valido dal 16/11/2026 al 30/04/2027: 34 codici, incluso `CAR` (CAR1 nel prospetto: 11:45–18:40, 6h55 retribuite). Le colonne sono `linea;codice;inizio;fine;ore_retribuite;turno_macchina;pontile_cambio;cavana;attivita;valido_dal;valido_al;fonte`; `mezzo_riferimento` è facoltativa. Si accettano date `gg/mm/aaaa` e `aaaa-mm-gg`, convertite internamente senza riscrivere il CSV. Lo schema precedente resta in `resources/history/` ed è consultabile fino al 15/11/2026. L'app non importa nominativi dei colleghi dai prospetti. Le ore lavorate derivano da inizio e fine; se il prospetto indica un valore inferiore, quel valore prevale. Dopo modifiche ai CSV, riavviare il servizio.

`resources/shift-trips.csv` collega i codici turno alle corse GTFS. Ogni riga associa **un turno a una corsa**; uno stesso turno può coprire linee diverse, come `LAA2` su Arancio e Blu. `da_ora` e `a_ora` delimitano il tratto nei casi di cambio equipaggio: lasciare entrambi vuoti soltanto se il turno copre l'intera corsa. Un cambio fra due fermate è valido; il dettaglio mostra soltanto le fermate effettivamente comprese nel tratto. `cambio_da_verificare` indica una coppia di codici visibile nel prospetto senza fermata di scambio certa. I codici e gli ID corsa devono restare identici a quelli nel catalogo e nel GTFS. Usa il punto e virgola come separatore e non inserirlo nei testi liberi. Le colonne `valido_dal` e `valido_al` permettono versioni successive degli schemi. Nella mappa e nell'elenco Orari il turno macchina identifica il mezzo e il turno del personale cambia all'ora della fermata di scambio. Il calendario mostra il tratto, le fermate e le attività quando si apre un turno. In caso di nuovo GTFS con ID diversi, le associazioni da aggiornare sono segnalate senza interrompere l'avvio dell'app.

### Aggiornare i prospetti senza modificare il codice

1. Fare una copia dei due CSV. In `resources/shift-catalog.csv` aggiungere una riga per ogni codice del nuovo schema con `valido_dal` e `valido_al`. Ridurre `valido_al` della vecchia riga al giorno prima: due periodi dello stesso codice non possono sovrapporsi. Compilare orario, ore retribuite, turno macchina, pontile, cavana, attività e fonte. La colonna facoltativa `mezzo_riferimento` è solo un riferimento del prospetto. Non inserire nominativi dei colleghi.
2. In `resources/shift-trips.csv` aggiungere le associazioni con le corse GTFS per lo stesso periodo. Per un cambio a bordo, creare due righe sulla stessa corsa: la prima termina con `a_ora`, la seconda inizia con `da_ora`, entrambe alla stessa fermata e ora. Se non è certo il punto di cambio, usare `cambio_da_verificare` e descrivere il dubbio in `nota`.
3. Eseguire `npm run shifts:check` e poi `npm test`. La prima verifica segnala righe duplicate, periodi senza turno e corse GTFS non più riconosciute. Correggere gli errori prima di aggiornare GitHub e Render. I dati personali non sono nei CSV.

Quando un utente aggiunge turni ripetuti scegliendo **Usa il prospetto valido per ogni data**, ciascuna data riceve l'orario della versione valida in quel giorno. I turni già salvati sono copie del prospetto al momento dell'inserimento, così un successivo aggiornamento del CSV non riscrive la cronologia personale. Per riallineare i turni futuri, aprirne uno, scegliere l'ambito della modifica e attivare la stessa opzione. L'app verifica tutte le date prima di salvare; se manca uno schema, non modifica alcuna voce.

Il modulo Turni è diviso in Calendario, Riepilogo ore e Inserisci turno. Toccando un turno si apre prima l'anteprima con il dettaglio delle corse; modifica ed eliminazione sono azioni separate. L'anteprima distingue la macchina principale del prospetto dalla macchina effettiva di ogni corsa, anche quando il personale passa da Arancio a Blu. Il modulo calcola automaticamente la durata tra inizio e fine; il campo Ore dal prospetto si usa solo per un totale inferiore. Un turno che oltrepassa mezzanotte resta attribuito alla data di servizio iniziale per i totali e per la distinzione feriale/festivo. I totali sono mostrati anche in ore decimali arrotondate al centesimo, con la virgola italiana; gli orari dei turni e delle fermate restano nel formato ore:minuti. Il codice turno offre suggerimenti personalizzati. I selettori di data e ora adottano i colori del tema e permettono anche l'inserimento diretto. La ripetizione richiede un intervallo in giorni e una data finale; si possono registrare Riposo, Riposo compensativo, Ferie, Congedo, Malattia e Infortunio.

Le date dei selettori sono mostrate come `GG/MM/AAAA`; il server conserva il formato ISO per ordinare e confrontare correttamente i giorni. Il riepilogo ore è sempre mensile anche se il calendario è in vista settimanale o giornaliera. Il **codice turno è facoltativo**: per una linea senza GTFS scegli data, inizio e fine, lascia vuoto il codice e salva; nel calendario comparirà **Turno libero**. Le ore retribuite sono calcolate dagli orari, salvo un valore inferiore inserito nel campo dedicato. Sono disponibili anche **Mancato riposo** (tutte le ore in voce separata, senza quota ordinaria o straordinaria) e **Permesso L.104**. Il riepilogo conta separatamente riposi, assenze, festività non godute, lavoro domenicale e festivo, notturno, straordinario e indennità. I contatori in giorni sono distinti per data di servizio, anche con più intervalli nella stessa giornata. Il totale ore lavorate somma le durate da inizio a fine; il totale ore retribuite somma i minuti del prospetto o quelli ridotti manualmente. Quando coincidono, compare soltanto «Totale ore». Le indennità, ad eccezione del buono pasto, si configurano **solo** in `resources/shift-allowances.csv` per qualifica, linea, codice, periodo (facoltativo) e ore minime. L'A.U. 15 € Arancio è proposta solo al comandante, non ai marinai o ispettori, secondo il CSV. Il buono pasto è l'unica regola automatica rimasta nel codice (da 6h30 retribuite). La cassa Arancio dipende solo dal CSV. Le condizioni sono indicazioni applicative da verificare col trattamento effettivo. Aggiungendo una nuova riga con un nuovo `id`, il sistema crea automaticamente la spunta e il contatore del riepilogo. Gli importi non sono sommati: sono conteggiate le giornate. Una modifica manuale alle spunte disattiva l'automatismo per quella voce di calendario; le serie automatiche calcolano ogni giornata con la regola valida per la data. Queste voci appartengono al calendario personale, non al CSV condiviso.

Nel riepilogo, ogni voce apre un dettaglio per data con le sole quote diverse da zero, comprese quelle negative. La voce **Giorni non lavorati** mostra nello stesso pannello anche i subtotali per Ferie, Malattia, Infortunio, Congedo e Permesso L.104. Il dettaglio giornaliero viene richiesto al server soltanto quando si apre il riepilogo.

### Corrispondenza con `2026.xlsx`

| Excel | App | Calcolo |
| --- | --- | --- |
| `E10:E40`, `E43` | Lavorate | Durata del turno; se il prospetto indica meno ore, prevale il valore inserito. |
| `F10:F40` | Oltre 6h30 | Per ogni giornata lavorata, minuti oltre 390. Più turni della stessa data condividono la soglia. |
| `Q10:Q40`, `Q42` | Sotto 6h30 | Minuti mancanti a 390 nelle giornate lavorate con durata positiva. |
| `E44 = SUM(F)-E45`, `T13 = E44-Q42` | Straordinario feriale | Quota feriale oltre 6h30 meno le ore mancanti a 6h30; il riposo compensativo sottrae altre 6h30 nel saldo dell'app. Può essere negativo. |
| `T14 = E45` | Straordinario festivo | Quota oltre 6h30 delle giornate festive, calcolata dalla data di servizio. |
| `G10:G40`, `E46` | Notturne da orario | Minuti tra le 22:00 e le 05:00 ricavati da inizio e fine. |
| `CALCOLI!AD` | Festività | Ricorrenze nazionali e 21 novembre veneziano del foglio; non tutte le domeniche. |

Le voci `E45`/`T14` (straordinario festivo) e `T17` (notturno festivo) sono manuali nel file Excel. L'app separa straordinario feriale e festivo secondo il giorno di servizio iniziale; il notturno 22:00–05:00 segue l'intervallo del turno e si divide anch'esso tra feriale e festivo. Le domeniche non hanno un conteggio dedicato e non sono evidenziate nel calendario; le festività sono evidenziate in rosso. Il riposo compensativo riduce di 6h30 il saldo, secondo la regola indicata dall'utente. Il calendario genera le feste per ogni anno: Pasqua rimane domenica, il giorno festivo mobile è il lunedì successivo. Il 4 ottobre è festa nazionale dal 2026; il 21 novembre è incluso perché compare nell'elenco del file ricevuto. Se le ore del prospetto sono inferiori alla presenza, il notturno mantiene la formula dell'Excel sull'intero intervallo. Il modulo calcola ore, non importi di busta paga.


### Aggiungere indennità senza cambiare codice

Il file `resources/shift-allowances.csv` contiene **una riga per ogni condizione di spettanza/suggerimento** e usa il separatore `;`:

`id;etichetta;linea;codice;qualifica;min_ore_retribuite;automatico;valido_dal;valido_al;fonte`

- `id`: identificatore stabile (lettere minuscole, numeri, underscore). Se è un nuovo ID, la voce appare automaticamente tra le spunte, nel dettaglio e nel riepilogo.
- `etichetta`: testo mostrato all'utente. Deve essere identico in tutte le righe con lo stesso ID.
- `linea`: `Arancio`, `Blu`, `DISP` o `*` per qualsiasi servizio.
- `codice`: codice esatto del turno o `*` per tutti i turni della linea. Le corrispondenze più specifiche prevalgono.
- `qualifica`: `captain`, `sailor`, `inspector` o `*` per tutti.
- `min_ore_retribuite`: minuti minimi per proporre la voce (es. 390 = 6h30). `automatico`: 1 = proposta automaticamente; 0 = voce selezionabile manualmente.
- `valido_dal` e `valido_al`: campi facoltativi, ISO `AAAA-MM-GG`; entrambe vuote = regola **permanente**, una sola presente = validità da quel giorno o fino a quel giorno; `fonte`: documento/criterio della regola.
- Per aggiungere una nuova indennità permanente, es. `speciale_porto;Indennità porto;Blu;*;captain;0;1;;;da verificare`, basta aggiungere una riga al CSV e riavviare/distribuire la versione. È un esempio inventato, non una spettanza verificata.
- Il buono pasto NON si inserisce nel CSV: è l'unica regola nel codice, proposta da 390 minuti retribuiti e modificabile manualmente.
- Le altre indennità non hanno regole automatiche scritte nel codice: seguono soltanto il CSV. I turni già salvati non vengono modificati retroattivamente.
- Non usare formule o espressioni di codice nel CSV. Un'indennità nuova è conteggiata come **una giornata** (0/1) e non come importo economico. Aggiungere altre modalità di calcolo richiederebbe un'estensione esplicita.
- Le regole *non* riscrivono le giornate già salvate nel database cifrato. Nessun dato personale deve essere inserito nel CSV. Aggiornamenti dei CSV vanno testati prima del deploy.
