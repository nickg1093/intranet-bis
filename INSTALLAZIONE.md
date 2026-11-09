# Intranet imbarcazioni: installazione e persistenza

## Requisiti e avvio in locale

Usare Node.js 26.x e npm 12.x. Dalla cartella del progetto:

```powershell
node --version
npm --version
npm ci
npm start
```

Aprire `http://localhost:3000`. Per scaricare e normalizzare il GTFS Alilaguna:

```powershell
npm run gtfs:update
```

La modalità locale salva il database in `data/app.db`. La migrazione aggiunge le tabelle preferiti e notifiche senza eliminare le tabelle e i dati già presenti. La cartella `data`, `.env` e `node_modules` sono escluse da Git.

Per testare l'archivio GitHub in locale, impostare le stesse tre variabili non segrete/di connessione previste in produzione: `GITHUB_DATA_REPO`, `GITHUB_TOKEN` e `DATA_ENCRYPTION_KEY`. Se non sono valorizzate, il test locale resta su SQLite locale e non contatta GitHub.

## Archivio cifrato GitHub

In produzione il database di lavoro si trova in una cartella temporanea effimera. Prima dell'avvio il server:

1. accede al branch privato `intranet-encrypted-data`;
2. legge `state/database.enc`, se presente;
3. verifica e decifra AES-256-GCM, decomprime e ripristina SQLite;
4. applica le migrazioni;
5. salva l'archivio cifrato prima di dichiararsi pronto.

Dopo ogni richiesta che modifica il database, il server attende il commit cifrato su GitHub prima di restituire la risposta di successo. Se GitHub non è raggiungibile, il client riceve HTTP 503 e la scrittura non viene presentata come completata. Le scritture sono serializzate per evitare conflitti sullo SHA del file. Il file viene compresso prima della cifratura; il limite corrente dell'archivio è 25 MiB.

La cifratura protegge il contenuto del database, inclusi profili, hash password, OTP e segnalazioni. Il branch dati resta privato. Git conserva la storia dei commit: ogni aggiornamento aggiunge una nuova versione cifrata e lo spazio storico cresce nel tempo. GitHub non è un database transazionale; questa modalità è pensata per un'app a basso volume e un solo processo server. Non va usata per più istanze concorrenti.

Il token deve essere un fine-grained personal access token limitato a questo solo repository, con permesso `Contents: Read and write`. La chiave `DATA_ENCRYPTION_KEY` deve essere esattamente 32 byte codificati in Base64. Generala una volta e conserva una copia offline sicura:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Non rigenerare la chiave: senza quella chiave l'archivio non è recuperabile. Non aggiungere mai token, chiave, `.env` o `data/app.db` al repository.

## GitHub e Render gratuito

Il repository previsto è `nickg1093/intranet-bis`, privato. Dopo la creazione e il caricamento del codice sul branch `main`, il primo avvio crea il branch dati e il primo snapshot. Render usa il piano `free`, senza PostgreSQL, disco persistente o dati salvati nel filesystem del servizio. Configurare in Render solo questi due segreti:

- `GITHUB_TOKEN`: token fine-grained limitato al repository, `Contents: Read and write`;
- `DATA_ENCRYPTION_KEY`: chiave Base64 generata sopra.

`GITHUB_DATA_REPO` è un normale valore di configurazione indicato nel Blueprint. In produzione il segreto JWT viene derivato con separazione di dominio dalla chiave principale; non serve un terzo segreto JWT.

## Limiti del piano gratuito

Render Free spegne il servizio dopo 15 minuti senza traffico, può riavviarlo in qualsiasi momento e perde i file locali a ogni riavvio o deploy. L'archivio GitHub consente di recuperare i dati, ma non può mantenere il server sempre disponibile. Il workflow `keepalive.yml` riduce gli spegnimenti per inattività, ma non impedisce manutenzioni o riavvii. È limitato a un job di un minuto su `ubuntu-slim`: con una chiamata ogni 10 minuti sono circa 4.320 minuti runner in un mese di 30 giorni, pari a circa 8,64 USD ai prezzi correnti. GitHub Free include 12 USD di compute al mese, condivisi con altri consumi; imposta il budget GitHub Actions per fermare l'utilizzo al raggiungimento del limite incluso se non vuoi addebiti. Prezzi e quote possono cambiare. Non è possibile garantire insieme disponibilità continua, nessun costo e piano Render gratuito.

Ogni scrittura trasferisce una copia compressa e cifrata del database a GitHub e crea un commit. Prima di usare molti account o segnalazioni, controllare dimensione e frequenza degli aggiornamenti. Il piano non supporta scalabilità orizzontale e non offre le garanzie di un database gestito.

## Codici email di registrazione

La registrazione usa OTP via SMTP. Senza un server SMTP raggiungibile, l'invio è disabilitato in produzione e la registrazione non può completarsi. Per rispettare la scelta di usare solo due segreti su Render, il Blueprint non include credenziali SMTP. Per abilitare gli OTP occorre usare il server mail aziendale già disponibile e configurarne i parametri; altrimenti l'app resta accessibile agli account già presenti nell'archivio.

## Note di sicurezza e disponibilità

Il login protegge pagine e API e i dati non vengono salvati nel browser come archivio condiviso. Il codice JavaScript necessario all'interfaccia viene comunque scaricato dal browser e può essere ispezionato con DevTools: una web app non può nascondere il codice client. Password, chiave di cifratura e token non devono essere inclusi nel codice client.

Il piano gratuito è adatto a prove e uso leggero, non a garantire un servizio aziendale sempre disponibile. Conservare una copia offline della chiave e predisporre una procedura di recupero del repository. Un branch cancellato o modificato da un amministratore GitHub può compromettere la disponibilità dell'archivio anche se il contenuto era cifrato.

