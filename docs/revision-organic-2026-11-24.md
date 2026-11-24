# ALI Utility 1.1.0 — revisione del 24/11/2026

## Stato di partenza verificato

`D:\Downloads\intranet-bis`, `main`, working tree pulito e GitHub allo stesso
commit `b8a376e1fa9e8cf466870796ca1deaf2d7f174fc`. Il sito indicato dall'utente
era già online con questo commit: health check `X-Deploy-Commit: b8a376e1fa9e`
e deploy Render manuale `dep-dc2cif67bikc7388a6tg`, servizio **Ali-utility**,
URL `https://intranet-imbarcazioni-aziendali.onrender.com/`.
Non usare il servizio omonimo con suffisso `-0cm2` come riferimento per il sito.

## Cause accertate e correzioni

- Cambio causale: il client richiamava il prospetto dopo `toggleKind()` anche
  per ferie/riposo/assenza, rimettendo la spunta `follow_catalog`. Il PUT la
  rifiutava. La causale ora governa campi visibili, obbligatorietà, adattamento,
  orari e indennità; il server normalizza anche payload dei client precedenti.
- Le eccezioni di data potevano essere scritte prima della validazione finale;
  la cancellazione per codice non interrompeva le regole non materializzate.
  Righe, eccezioni, regole e preferenze ora cambiano nella stessa transazione.
  Modifiche singole vengono distaccate dalla serie; spostamenti ed eliminazioni
  registrano eccezioni. Le modifiche future dividono le regole e copiano le
  eccezioni; le operazioni per codice coprono anche regole ancora non espanse.
- Snapshot meteo: la cache poteva mostrare dati precedenti a quelli già in
  SQLite e una lettura API poteva precedere la scrittura dello storico. Ora
  ogni acquisizione salva prima della pubblicazione e le risposte riuniscono
  la cache con le ultime righe committate. Le rettifiche alla stessa chiave
  aggiornano lo storico; repliche identiche non riscrivono il DB.
- METAR scaricava il solo report corrente. La richiesta ufficiale di 48 ore
  è stata verificata: 96 report disponibili nel controllo del 24/11. Tutti i
  timestamp sono acquisiti, con limiti 9999/CAVOK conservati. Il controllo resta
  ogni cinque minuti, condiviso tra utenti, con ETag/304 e timeout.
- vePORTO: i log Render riportavano ripetutamente assenza di visibilimetri
  recenti e timeout METAR. Nel controllo diretto alle **21:00:20 del 24/11/2026,
  Europe/Rome**, il servizio era raggiungibile ma le tre misure erano delle
  **20:35**, oltre il limite applicativo di 25 minuti. È un ritardo della fonte
  osservato, non prova di un campione perso da SQLite. Ora vengono conservati
  anche campioni pubblicati più vecchi, entro 48 ore; si sceglie l'ultimo
  timestamp valido indipendentemente dall'ordine delle righe.
- Il collector attendeva tutte le fonti prima di salvare. Ora ogni fonte
  scrive subito al completamento, indipendentemente dalle altre. Il
  consolidamento cifrato è separato, con controllo ogni cinque minuti delle
  scritture pendenti di tutto il DB, compresi MOSE e recuperi. I GET non
  attendono un upload remoto estraneo; le risposte alle mutazioni continuano
  ad attendere conferma della persistenza. Lo shutdown ferma i collector e
  consolida le scritture, entro il budget già presente del server.
- La marea JSON salvava il solo campione scelto. Ora recupera tutti i
  timestamp pubblicati dei due sensori Punta Salute, mantenendo provenienza
  e sensore nella nuova tabella e lo storico aggregato compatibile. I dati
  precedenti non vengono retroattivamente attribuiti a una fonte inventata.
- MOSE era acquisito su richiesta e tenuto soltanto in memoria. Ora ha un
  collector autonomo che rispetta le cache esistenti e uno snapshot SQLite
  ripristinabile, con orari e freschezza rivalutati dopo il riavvio.
- La classe `.tide-now` era usata sia dal valore HTML sia dalla linea SVG:
  l'opacità della linea attenuava anche la misura. Lo stile SVG ora è confinato
  al grafico. Un flag esplicito di indisponibilità non può produrre una sintesi
  verde grazie alla sola presenza di un vecchio numero e timestamp.

## Interfaccia e preferenze

`app.css` contiene esclusivamente i token condivisi; tutti i componenti e le
regole responsive sono in `unified-ui.css`. Rimosse dichiarazioni superate
nei medesimi selettori/contesti, senza dipendenze CSS. Pannelli ordinari flat;
ombre per overlay, menu e header sovrapposto. Header compatto, azioni secondarie
con etichette nel menu, navigazione e controlli principali alti almeno 44 px.

Il livello marea precede la ricerca ed è coerente con la Home per gerarchia,
unità, colori, stato e orari. Righe meteo uniformi con accesso allo storico e
ultimo controllo distinto dalla misura. Transiti critici, incerti e ordinari
mantengono azioni e spiegazioni, con gerarchia e bordi più leggeri.

Calendario neutro: solo numero festivo rosso, solo oggi cerchiato, selezione
sottolineata, colore solo sul turno. Causali lunghe abbreviate nella griglia
con denominazione intera accessibile. Calendario e Riepilogo sono due tab da
tastiera; `+ Inserisci turno` è un'azione separata. Nel riepilogo, icone dopo
i numeri all'estrema destra, righe interamente azionabili.

Palette di 60 colori e HEX, anteprima e testo con contrasto almeno 4,5:1.
Scelte rapide: colori recenti e frequenti. `user_shift_colors` memorizza
ultimo colore e utilizzi per utente/codice di lavoro o causale. L'aggiornamento
avviene nella transazione del salvataggio validato. La modifica apre con il
colore esistente; il cambio di codice/causale propone la preferenza relativa.
Area personale: elenco, modifica, ripristino singolo o completo, senza cambiare
i turni esistenti. Esportazione, revoca calendario e cancellazione account
includono queste preferenze; le scelte privacy non sono state versionate.

Personalizza home: anteprima dell'ordine, drag-and-drop, pulsanti Sposta su/giù,
annullamento, ripristino e salvataggio nell'account (`user_ui_preferences`).
L'ordine salvato viene riapplicato al DOM, quindi anche a layout e tastiera;
rimossa la disposizione `dense` che poteva scavalcare l'ordine. I pannelli nuovi
vengono aggiunti alle preferenze preesistenti. Aggiornamento al ritorno in
foreground e alla riconnessione, senza riscrivere bozze del form.

Mancato riposo resta una causale con orari e durata, senza adattamento al
catalogo: non cambia la formula di riepilogo esistente. Le eventuali indennità
sono selezioni manuali; non vengono inventati suggerimenti da una linea.

## CSV e migrazioni

Vedere `boats-extensible.md`: attributi JSON tipizzati opzionalmente tramite
sidecar, intestazioni dinamiche, API e schede, aggiunta/rimozione di colonne,
encoding e separatori validati, rinomina per ID esistente e rollback completo.
I campi supplementari non diventano regole operative. Aggiornato soltanto
l'esempio, senza modificare i quattro CSV operativi dell'utente.

Migrazioni additive: `boats.attributes_json`, `tide_sensor_observations` con
indice temporale, `user_ui_preferences`, `user_shift_colors`. Gli ID e i
riferimenti esistenti restano validi. Versione pacchetto 1.1.0, cache SW v51.
L'aggiornamento della PWA conserva il flusso di conferma già esistente.

## Verifiche riproducibili

- `npm test`: test unitari e HTTP con preloader isolato, inclusi CRUD,
  rollback, ricorrenze, due utenti, palette, preferenze dopo riapertura DB,
  revoca/esportazione, CSV, HTTP 304, rinnovo 401, fonte lenta/fallita,
  timestamp fuori ordine, rettifiche, recupero storico e ripristino MOSE.
- `npm run shifts:check`: cataloghi reali immutati, 75 turni, 285 tratti GTFS,
  3 regole indennità, zero problemi.
- `scripts/review-fixture.mjs`: server solo su 127.0.0.1, database nuovo in
  cartella temporanea, utenti sintetici DEMO/DEMO2, fonti e GitHub disabilitati.
  Non avviare `src/server.js` per le prove con dati dimostrativi.
- `scripts/review-e2e.mjs`: Playwright come strumento di sviluppo esterno,
  nessuna dipendenza di produzione aggiunta. `PLAYWRIGHT_MODULE` può indicare
  il modulo del runtime Codex; `REVIEW_BASE_URL` deve puntare alla fixture.
  `REVIEW_BASELINE_URL` abilita il confronto con la copia precedente servita
  da un'altra fixture; `REVIEW_OUTPUT` sceglie la cartella delle prove.
- Browser Edge/Chromium: viewport 320/360/390/430/1280, chiaro/scuro, Home,
  login, Marea, Meteo, Flotta, Orari, Mappa, transiti +90, calendario, riepilogo
  e inserimento. Prove del riordino tra contesti, drag, tastiera, annullamento,
  CRUD dal form, palette, aggiornamenti live con input/focus/scroll preservati,
  testo al 200%, apertura della corsa critica su mappa/rail e isolamento ruoli.
  Le mappe del confronto usano tasselli trasparenti di test per non scaricare
  ripetutamente immagini da OSM; geometrie, GTFS e logica sono quelli reali.

## Limiti e rilascio

Esito locale finale: **175 test superati**, zero fallimenti; controllo CSV senza
problemi; **250 controlli browser e 240 screenshot prima/dopo**, zero errori
JavaScript. Verificati anche font, sfondi e colore dei pulsanti effettivamente
calcolati, per intercettare regressioni dei token CSS. Ulteriore prova browser
su modifica preferenze dall'area personale, turni esistenti invariati e doppio
tocco su Inserisci turno senza perdita della bozza. Le prove automatiche non
sostituiscono l'ispezione visiva: gli screenshot finali sono stati ricontrollati.

I viewport emulati non sostituiscono prove fisiche su Android/iOS, gesture di
sistema e aggiornamenti della PWA installata. Non è dichiarata una
certificazione WCAG completa: sono verificati i controlli descritti e il
contrasto della palette. Le lacune che una fonte non pubblica non vengono
inventate. Nessuna diagnosi di tutti i buchi storici di produzione senza
consultare l'archivio personale, che questa revisione non ha aperto.

Render Free può sospendere o riavviare il processo: i collector sono autonomi
mentre il server è attivo. Polling attivo ogni minuto e richieste condivise/
condizionali contengono traffico e memoria; 5 GB/mese resta un obiettivo da
misurare sul traffico effettivo, non una garanzia senza dati d'uso.

Nessun deploy è autorizzato da questa revisione. Dopo CI riuscita, il rilascio
autorizzato dovrà scegliere il commit collaudato nel servizio **Ali-utility**,
attendere stato `live`, verificare `/healthz` e il suo `X-Deploy-Commit`, poi
eseguire uno smoke test con un account di prova autorizzato. Non cambiare ramo
dati, chiavi, configurazione dei servizi, consensi o CSV per il solo deploy.

Fonti pubbliche verificate: [Open Data CPSM](https://dati.venezia.it/sites/default/files/dataset/opendata/vento.json),
[API METAR ufficiale](https://aviationweather.gov/data/api/),
[report LIPZ di 48 ore](https://aviationweather.gov/api/data/metar?ids=LIPZ&format=json&hours=48),
[vePORTO](https://veporto.it/VePorto/weather).
