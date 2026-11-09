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

Compilare `resources/boats.csv` con una riga per mezzo. Il separatore è il punto e virgola; i nomi delle colonne sono già presenti nel file. Le soglie sono espresse in centimetri. Il servizio importa e aggiorna le schede all'avvio, quindi dopo aver modificato il CSV riavviare localmente o distribuire la modifica su Render. Il file di esempio è `resources/boats.example.csv`. Le righe vuote e quelle che iniziano con `#` vengono ignorate; nomi e targhe devono essere univoci.

### Maree e corse

Le misure e gli estremali di previsione vengono letti dagli endpoint JSON ufficiali `livello.json` e `previsione.json` del Centro Maree. La misura viene convertita da metri a centimetri; le previsioni sono espresse in centimetri. Il grafico usa le misure locali persistite nelle ultime sei ore e interpola la curva tra gli estremali ufficiali. Se la fonte non risponde, non genera valori simulati e indica che il transito non è determinabile.

Il GTFS è organizzato per `trip_id`: ogni corsa si apre e mostra le sue fermate in sequenza, con i soli campi `departure_time`. Il capolinea può apparire come destinazione, ma il suo orario di arrivo non viene mostrato. Per aggiornare il feed eseguire `npm run gtfs:update`.

Eseguire i controlli automatici con `npm test`.

## Persistenza cifrata su GitHub

In produzione il database SQLite viene ripristinato dal branch privato `intranet-encrypted-data`, cifrato con AES-256-GCM, compresso e caricato come `state/database.enc`. Il server attende il commit prima di confermare una scrittura all'utente; se GitHub non è raggiungibile risponde 503. Il file ha un limite di 25 MiB.

Il token deve essere un fine-grained PAT limitato a `nickg1093/intranet-bis`, permesso `Contents: Read and write`. Generare una chiave dati da 32 byte con:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Conservarne una copia offline: senza la chiave, i backup non si possono decifrare. Non committare token, chiave, `.env` o il database locale. Ogni modifica crea uno snapshot cifrato e un commit; la cronologia cresce. GitHub non è un database transazionale: la modalità è adatta a un singolo processo e volumi contenuti, non a più istanze o picchi di scritture simultanee. Cinquanta account con attività sporadica non equivalgono a cinquanta modifiche contemporanee; controllare dimensioni, frequenza e limiti API prima di un uso intenso.

## Render

Il Blueprint `render.yaml` configura il piano Free, senza PostgreSQL né disco persistente. Impostazioni non segrete: `GITHUB_DATA_REPO`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_FROM`. Segreti da inserire nel pannello Render:

- `GITHUB_TOKEN`: PAT GitHub limitato al repository e a Contents;
- `DATA_ENCRYPTION_KEY`: chiave Base64 generata sopra;
- `SMTP_PASS`: password per app Gmail.

Il JWT di produzione deriva dalla chiave dati. Render Free può sospendere il servizio dopo 15 minuti senza traffico, riavviarlo in qualsiasi momento e cancellare i file locali ai riavvii o deploy. Il workflow GitHub `keepalive.yml` riduce le sospensioni per inattività ma non garantisce disponibilità continua. Il servizio ha una sola istanza e il piano non supporta scalabilità orizzontale. Controllare i limiti di Render e il consumo GitHub Actions; prezzi e quote possono cambiare.

## OTP con Gmail

Il mittente configurato è `progettirender@gmail.com`; l'SMTP è `smtp.gmail.com`, porta 587 con STARTTLS. Attivare la verifica in due passaggi dell'account Google e creare una password per app. Inserirla esclusivamente nel segreto Render `SMTP_PASS`; non usare la password Google normale e non inviare la password per app in chat o nel repository. Google richiede la verifica in due passaggi per creare password per app e può revocarle dopo un cambio della password principale.

In locale lasciare `SMTP_PASS` vuota: l'OTP viene simulato nella console. In produzione senza password valida l'invio OTP e la registrazione non funzionano. Gmail personale può limitare l'invio oltre 500 messaggi al giorno e la consegna può dipendere dai controlli antispam.

## Sicurezza

Pagine e API richiedono autenticazione. Il codice dell'interfaccia, essendo inviato al browser, può comunque essere ispezionato con DevTools; credenziali e chiavi restano solo lato server. Conservare una copia offline della chiave e predisporre il recupero dell'archivio cifrato.
