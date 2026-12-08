# Matrice di copertura – Guida all’uso

Base: v135 `8a8cfccc74d0b1b3cf1e995a034207c72f757627`. Riferimenti storici: audit v128 (7 pagine), prove Cambio turno v131 (26 pagine). I nomi prevalenti sono quelli del codice v135. `guest`: accesso pubblico; `member`: approvato; `swap`: Comandante/Marinaio; `discussion`: Comandante/Ispettore; `crew`: qualifiche operative, secondo disponibilità e autorizzazioni; `admin`: ruolo amministrativo. Consensi e controlli server invariati. Ogni riga è collegata al controllo sorgente; i test automatici del catalogo verificano l’esistenza dei riferimenti, non equivalgono a rieseguire ogni operazione reale. Le prove dinamiche sono documentate nei risultati dei workflow.

| Area | Operazione | Percorso | Accesso | Scheda | Controllo di riferimento | Verifica prevista |
|---|---|---|---|---|---|---|
| Primo accesso | Accedere all’app | Schermata di accesso | guest | accesso-login | `#form-login` | Catalogo + controllo sorgente; browser secondo suite |
| Primo accesso | Registrare e verificare l’account | Accesso → Registrati | guest | accesso-register | `#show-register` | Catalogo + controllo sorgente; browser secondo suite |
| Primo accesso | Orientarsi al primo ingresso | Primo accesso → Home | member | accesso-welcome | `#dashboard` | Catalogo + controllo sorgente; browser secondo suite |
| Primo accesso | Recuperare l’accesso | Schermata di accesso | guest | accesso-recover | `#form-login` | Catalogo + controllo sorgente; browser secondo suite |
| Home | Orientarsi e cambiare sezione | Home → scheda | member | home-navigation | `#dashboard` | Catalogo + controllo sorgente; browser secondo suite |
| Home | Personalizzare la Home | Home → Personalizza home | member | home-custom | `#home-customize` | Catalogo + controllo sorgente; browser secondo suite |
| Home | Installare o aggiornare l’app | Altre azioni | member | home-install | `#btn-install` | Catalogo + controllo sorgente; browser secondo suite |
| Home | Uscire dall’account | Altre azioni → Esci | member | home-logout | `#btn-logout` | Catalogo + controllo sorgente; browser secondo suite |
| Home | Consultare privacy, avvertenze e crediti | Schermata di accesso / piè di pagina → Informativa privacy, avvertenze e crediti | guest | home-legal | `a[href="/legal.html"]` | Catalogo + controllo sorgente; browser secondo suite |
| Area personale | Consultare il profilo e il calendario | Barra → Area personale | member | profilo-account | `#btn-profile` | Catalogo + controllo sorgente; browser secondo suite |
| Area personale | Modificare email o password | Area personale | member | profilo-security | `#btn-req-otp-prof` | Catalogo + controllo sorgente; browser secondo suite |
| Area personale | Gestire colori, tema e promemoria | Area personale → Preferenze | member | profilo-preferences | `#profile-reset-colors` | Catalogo + controllo sorgente; browser secondo suite |
| Area personale | Consultare e gestire le scelte privacy | Altre azioni → Privacy e consensi | member | profilo-privacy | `[aria-label="Privacy e consensi"]` | Catalogo + controllo sorgente; browser secondo suite |
| Calendario turni | Inserire un turno | Home → Calendario turni → Calendario | member | calendario-add | `#shift-add` | Catalogo + controllo sorgente; browser secondo suite |
| Calendario turni | Registrare un riposo o un’assenza | Calendario turni → Inserisci turno | member | calendario-rest | `#shift-kind` | Catalogo + controllo sorgente; browser secondo suite |
| Calendario turni | Modificare o eliminare un turno | Calendario turni → turno → anteprima | member | calendario-edit | `#shift-preview-edit` | Catalogo + controllo sorgente; browser secondo suite |
| Calendario turni | Ripetere un turno e gestire il colore | Calendario turni → Salva turno → Controlla il turno | member | calendario-repeat | `#shift-interval` | Catalogo + controllo sorgente; browser secondo suite |
| Calendario turni | Consultare ore, indennità e riepiloghi | Calendario turni → Riepilogo ore | member | calendario-summary | `#shift-tab-summary` | Catalogo + controllo sorgente; browser secondo suite |
| Calendario turni | Leggere il dettaglio operativo del turno | Calendario turni → turno → anteprima | member | calendario-detail | `#shift-preview-title` | Catalogo + controllo sorgente; browser secondo suite |
| Calendario turni | Consultare l’equipaggio da calendario | Calendario turni / Orari → dettaglio → codice personale | crew | calendario-crew | `#crew-title` | Catalogo + controllo sorgente; browser secondo suite |
| Calendario turni | Segnalare un turno mancante | Calendario turni → dettaglio | member | calendario-report | `#shift-report-missing` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Scegliere come iniziare un cambio | Home → Cambio turno → Nuovo cambio | swap | cambi-start | `#swap-new` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Offrire un turno in Bacheca | Cambio turno → Nuovo cambio → Offri un turno | swap | cambi-offer | `#swap-submit` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Cercare un collega nel Prospetto | Cambio turno → Prospetto / Cerca nel prospetto | swap | cambi-roster | `#swap-tab-roster` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Proporre un cambio a un collega | Cambio turno → Nuovo cambio → Proponi a un collega | swap | cambi-direct | `#swap-bundle-panel` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Proporre un cambio su più date | Cambio turno → Prospetto o Proponi a un collega → proposta | swap | cambi-multi | `#swap-bundle-panel` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Rispondere a un’offerta o proposta | Cambio turno → Bacheca / I miei cambi → Da gestire | swap | cambi-respond | `#swap-tab-mine` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Preparare l’email e aggiornare i calendari | Cambio turno → I miei cambi → In corso | swap | cambi-email | `#swap-review-confirm` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Copiare un’offerta per WhatsApp | Cambio turno → I miei cambi → offerta aperta | swap | cambi-whatsapp | `#swap-tab-mine` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Seguire lo stato e recuperare una bozza | Cambio turno → I miei cambi | swap | cambi-status | `#swap-tab-mine` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Gestire condivisione e reperibilità | Cambio turno → Prospetto → Il mio calendario condiviso / Privacy e consensi | swap | cambi-share | `#swap-roster-policy-open` | Catalogo + controllo sorgente; browser secondo suite |
| Orari | Trovare una partenza o un turno macchina | Home → Orari → Partenze | member | orari-departures | `#schedule-tab-list` | Catalogo + controllo sorgente; browser secondo suite |
| Orari | Leggere una corsa sulla Mappa | Orari → Mappa / Partenze → corsa | member | orari-map | `#schedule-tab-map` | Catalogo + controllo sorgente; browser secondo suite |
| Orari | Controllare i transiti sotto i ponti | Orari → Transiti | member | orari-transit | `#schedule-tab-transit` | Catalogo + controllo sorgente; browser secondo suite |
| Orari | Leggere avvicendamenti e personale | Orari → Partenze o Mappa → corsa | crew | orari-crew | `#crew-title` | Catalogo + controllo sorgente; browser secondo suite |
| Orari | Consultare le assegnazioni delle barche | Orari → Assegnazioni | member | orari-assignments | `#schedule-tab-assignments` | Catalogo + controllo sorgente; browser secondo suite |
| Orari | Assegnare una barca o copiare da ieri | Orari → Assegnazioni | Operatività | orari-assign | `#machine-copy-previous` | Catalogo + controllo sorgente; browser secondo suite |
| Orari | Cambiare barca durante un turno | Orari → Assegnazioni → Data di servizio → Modifica | Operatività | orari-change | `#machine-editor-submit` | Catalogo + controllo sorgente; browser secondo suite |
| Orari | Consultare lo storico delle assegnazioni | Orari → Assegnazioni | Storico modifiche | orari-history | `#machine-changes-details` | Catalogo + controllo sorgente; browser secondo suite |
| Flotta | Trovare e consultare una barca | Home → Flotta → Scheda imbarcazione | member | flotta-boat | `#vessel-query` | Catalogo + controllo sorgente; browser secondo suite |
| Flotta | Salvare e ritrovare un’imbarcazione preferita | Flotta → Scheda imbarcazione / Altre azioni | member | flotta-favorites | `#btn-favorites` | Catalogo + controllo sorgente; browser secondo suite |
| Flotta | Consultare e scrivere nella Discussione | Flotta → Discussione | discussion | flotta-discussion | `#fleet-tab-reports` | Catalogo + controllo sorgente; browser secondo suite |
| Meteo lagunare | Leggere visibilità, vento e altri dati | Home → Meteo lagunare | member | meteo-read | `#meteo-tab-visibilita` | Catalogo + controllo sorgente; browser secondo suite |
| Meteo lagunare | Consultare lo storico di un sensore | Meteo lagunare → riga del sensore | member | meteo-history | `#meteo-history-dialog` | Catalogo + controllo sorgente; browser secondo suite |
| Marea | Leggere livello, previsione e MOSE | Home → Marea | member | marea-read | `#tide-observation-title` | Catalogo + controllo sorgente; browser secondo suite |
| Marea | Ingrandire il grafico della marea | Marea → Andamento della marea | member | marea-chart | `#tide-interval` | Catalogo + controllo sorgente; browser secondo suite |
| Marea | Verificare le soglie per una barca | Marea → Transito imbarcazione | member | marea-threshold | `#tide-transit-title` | Catalogo + controllo sorgente; browser secondo suite |
| Ordinanze | Cercare e filtrare un’ordinanza | Home → Orari → Ordinanze · BETA | member | ordinanze-search | `#ordinances-query` | Catalogo + controllo sorgente; browser secondo suite |
| Ordinanze | Aprire l’atto originale e verificare la validità | Ordinanze → risultato / Fonti e aggiornamento | member | ordinanze-official | `#ordinances-sources-dialog` | Catalogo + controllo sorgente; browser secondo suite |
| Documenti utili | Trovare un documento | Home → Documenti utili | member | documenti-search | `#documents-search` | Catalogo + controllo sorgente; browser secondo suite |
| Documenti utili | Aprire, ingrandire o scaricare un file | Documenti utili → Apri file | member | documenti-open | `#document-preview` | Catalogo + controllo sorgente; browser secondo suite |
| Documenti utili | Caricare, modificare o rimuovere un documento | Documenti utili → Gestisci documenti / Gestione utenti → Gestisci documenti | Gestione raccolta | documenti-manage | `#documents-manage` | Catalogo + controllo sorgente; browser secondo suite |
| Notifiche | Aprire una notifica e raggiungere il contenuto | Barra superiore → Notifiche | member | notifiche-open | `#btn-notifications` | Catalogo + controllo sorgente; browser secondo suite |
| Notifiche | Segnare le notifiche come lette | Notifiche | member | notifiche-read | `#notification-read-all` | Catalogo + controllo sorgente; browser secondo suite |
| Notifiche | Consultare i nuovi documenti pubblicati | Notifiche → Documenti → Apri documento | member | notifiche-documenti | `[data-notification-filter="documents"]` | Catalogo + controllo sorgente; browser secondo suite |
| Gestione utenti | Approvare e aggiornare un account | Altre azioni → Gestione utenti | admin | admin-approve | `#btn-admin` | Catalogo + controllo sorgente; browser secondo suite |
| Gestione utenti | Aggiornare o importare il GTFS | Gestione utenti → Strumenti di servizio → Aggiornamento GTFS | admin | admin-gtfs | `#admin-seasonal-tools` | Catalogo e test di importazione isolata |
| Gestione utenti | Disattivare o eliminare un account | Gestione utenti → Utenti | admin | admin-deactivate | `#admin-tab-users` | Catalogo + controllo sorgente; browser secondo suite |
| Gestione utenti | Gestire segnalazioni e backup | Gestione utenti | admin | admin-reports | `#admin-catalog-reports` | Catalogo + controllo sorgente; browser secondo suite |
| Cambio turno | Cambiare turno nella stessa giornata | Cambio turno → proposta → Stessa giornata | swap | cambi-stessa-giornata | `#swap-bundle-panel` | Browser e motore esistente |
| Cambio turno | Spostare un riposo con un cambio su due giornate | Cambio turno → proposta → Due giornate | swap | cambi-spostare-riposo | `#swap-bundle-panel` | Browser e motore esistente |
| Gestione utenti | Modificare un account | Gestione utenti → Utenti → Modifica | admin | admin-edit | `#admin-edit-modal` | Browser, API amministrativa invariata |

| Orari | Correggere o rimuovere una fascia | Orari → Assegnazioni | Operatività | orari-correct | `#machine-editor-submit` | Browser/API permessi |
| Gestione utenti | Modificare i permessi individuali | Gestione utenti → Utenti → Permessi | admin | admin-permissions | `#permission-dialog` | Browser/API permessi |

Percorso Permessi individuali: tocco della riga, anteprima automatica lato server, Salva modifica/Annulla, ritorno alla riga; collaudo candidato 4c9ec7a7187ac0112e2a9258033422739bbd818f, [Permessi browser](https://github.com/nickg1093/intranet-bis/actions/runs/47838173703). Nessuna variazione al perimetro delle sei regole.

## Aggiornamento stagionale

La scheda `orari-departures` include la data di servizio; `admin-gtfs` include il recupero e l’importazione manuale. La guida operativa dettagliata è `resources/LEGGIMI-TURNI.md`. I risultati di collaudo sono nel workflow GTFS stagionale isolato; le verifiche di consumo reale sono separate.

## Materiali illustrati v146

Riferimento Live: `85f223db2bb1c508d35b8ad063778f90807f8f30` (8 dicembre 2026). La [scheda documentale v146](materiali-guida-v146.md) registra la provenienza delle schermate, le esclusioni e le condizioni per la pubblicazione protetta. La matrice precedente resta lo storico dei controlli, non un'attestazione di nuova esecuzione integrale.
