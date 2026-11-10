# Intranet imbarcazioni: installazione e persistenza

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

`resources/boats.csv` contiene 73 imbarcazioni ricavate dal prospetto `pax.pdf`: il primo numero della determina (per esempio `100` in `100+2`) è registrato come portata passeggeri. Il separatore è il punto e virgola. Per ora sono obbligatori solo `nome` e `portata_passeggeri`. Targa e soglie di transito sono facoltative; quando verranno fornite, usare le colonne `targa`, `soglia_tronchetto_cm` e `soglia_scomenzera_cm` come nel file `resources/boats.example.csv`. Finché le soglie sono vuote l'app non dichiara il transito consentito. Il servizio importa e aggiorna le schede all'avvio, quindi dopo aver modificato il CSV riavviare localmente o distribuire la modifica su Render. Le righe vuote e quelle che iniziano con `#` vengono ignorate; nomi e targhe compilate devono essere univoci.

### Maree e corse

Le misure e gli estremali di previsione vengono letti dagli endpoint JSON ufficiali `livello.json` e `previsione.json` del Centro Maree. La misura viene convertita da metri a centimetri; le previsioni sono espresse in centimetri. Il server tenta di recuperare anche la tabella ufficiale delle ultime 24 ore della stazione Punta Salute. Il sito del Comune può però bloccare le richieste dagli IP dei server: ciò accade attualmente su Render e anche su GitHub Actions. In quel caso il grafico usa le osservazioni raccolte ogni cinque minuti e salvate nell'archivio cifrato; se Render Free è rimasto sospeso, la parte non raccolta delle sei ore precedenti resta vuota. La curva futura interpola gli estremali pubblicati e tutti i livelli visualizzati sono arrotondati a centimetri interi. Se la misura corrente non è disponibile, il transito non viene dichiarato consentito.

La pagina iniziale contiene Marea, Flotta, Orari e Turni. Si entra toccando un pannello e si torna con **Indietro** o con il comando Indietro del browser/telefono. Turni indica che la sorgente dati non è ancora configurata. La Flotta riepiloga i transiti oltre soglia ora e nelle prossime due ore. Finché le soglie nel CSV sono vuote, non viene emessa una valutazione di transitabilità.

Il GTFS è organizzato per `trip_id`: ogni corsa si apre e mostra le sue fermate in sequenza, con i soli campi `departure_time`. Il capolinea può apparire come destinazione, ma il suo orario di arrivo non viene mostrato. Per aggiornare il feed eseguire `npm run gtfs:update`.

Eseguire i controlli automatici con `npm test`.

## Persistenza cifrata su GitHub

In produzione il database SQLite viene ripristinato dal branch privato `intranet-encrypted-data`, cifrato con AES-256-GCM, compresso e caricato come `state/database.enc`. Il server attende il commit prima di confermare una scrittura all'utente; se GitHub non è raggiungibile risponde 503. Il file ha un limite di 25 MiB.

La cartella `C:\Users\Nickg\Desktop\Intranet-BIS\data` è intenzionalmente separata da `main`: conserva account, segnalazioni e preferiti nei test locali quando si aggiorna il codice. In produzione il disco di Render è temporaneo e l'archivio cifrato nel branch dati è la fonte persistente. Non copiare il database locale sul branch del codice.

Le categorie guidate sono in `resources/report-categories.csv`. Solo gli amministratori possono chiudere una segnalazione. Il primo amministratore è la matricola **745**, promossa all'avvio solo se l'account è già verificato; la promozione viene registrata una volta nel database. Dal pulsante Gestione utenti l'amministratore assegna gruppi e altri amministratori, disattiva un account per consentire una nuova registrazione con la stessa matricola/email oppure elimina un account senza cronologia. Le segnalazioni esistenti conservano sempre l'autore.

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

Il JWT di produzione deriva dalla chiave dati. Render Free può sospendere il servizio dopo 15 minuti senza traffico, riavviarlo in qualsiasi momento e cancellare i file locali ai riavvii o deploy. Il workflow GitHub `keepalive.yml` riduce le sospensioni per inattività ma non garantisce disponibilità continua. Il servizio ha una sola istanza e il piano non supporta scalabilità orizzontale. Controllare i limiti di Render e il consumo GitHub Actions; prezzi e quote possono cambiare.

## OTP con Gmail su Render Free

Render Free blocca le connessioni SMTP sulle porte standard. La password per app e SMTP possono funzionare sul PC ma non dal servizio Render. Per mantenere Gmail senza un provider email aggiuntivo, il progetto include `google-apps-script/gmail-otp-bridge.gs`: Render chiama lo script via HTTPS e lo script invia la mail dal tuo account.

1. Accedi a [script.google.com](https://script.google.com) con `progettirender@gmail.com` e crea un nuovo progetto.
2. Sostituisci il contenuto di `Code.gs` con `google-apps-script/gmail-otp-bridge.gs` e, in **Impostazioni progetto**, abilita la visualizzazione del file manifest `appsscript.json`; sostituiscilo con quello incluso nel progetto.
3. Seleziona ed esegui `generateBridgeSecret`. Autorizza l'invio email. Copia il valore registrato nell'esecuzione e conservalo: non va committato né inviato in chat.
4. Da **Distribuisci → Nuova distribuzione → App web**, imposta **Esegui come: Me** e accesso **Chiunque**. Distribuisci e copia l'URL che termina in `/exec`.
5. In Render → servizio → **Environment**, imposta `GMAIL_BRIDGE_URL` con l'URL `/exec` e `GMAIL_BRIDGE_SECRET` con il valore generato. Salva e attendi il deploy.
6. Prova una nuova registrazione con un indirizzo controllato. Se cambi il codice Apps Script, crea una nuova versione della distribuzione.

Lo script non registra email o codici OTP nei log. Il segreto è una credenziale: chi può leggere o modificare il progetto Google potrebbe accedervi. Apps Script e Gmail personale hanno quote giornaliere di invio definite da Google; controllale nel pannello del tuo account. In locale puoi continuare a usare SMTP con `.env` oppure simulare le email senza credenziali. Non usare una password Google normale.

Il CSV viene letto **solo all'avvio**. La riga ripetuta nei log insieme a `Running node src/server.js` e `SIGTERM` indica quindi nuovi avvii di Render, non un caricamento periodico del CSV. Il workflow keep-alive tenta fino a quattro richieste quando Render restituisce un errore temporaneo. Il ping interno funziona soltanto mentre il processo è vivo; il workflow GitHub e l'eventuale trigger Apps Script sono i controlli esterni. Anche con questi controlli Render Free può riavviare il servizio e non garantisce disponibilità continua.

Per un secondo ping con l'account Google già usato per gli OTP, aggiornare `Code.gs` e `appsscript.json` con i file in `google-apps-script`, poi eseguire una volta `installKeepAliveTrigger` dall'editor Apps Script e autorizzare le nuove richieste. La funzione crea un solo trigger ogni 10 minuti e chiama `/healthz` via HTTPS; non serve modificare le variabili Render. Verificare nella sezione **Attivatori** di Apps Script che il trigger `keepRenderAwake` sia presente. Gli orari dei trigger possono variare e Render Free può riavviare il servizio in qualsiasi momento.

## Sicurezza

Pagine e API richiedono autenticazione. Il codice dell'interfaccia, essendo inviato al browser, può comunque essere ispezionato con DevTools; credenziali e chiavi restano solo lato server. Conservare una copia offline della chiave e predisporre il recupero dell'archivio cifrato.
