# ALI Utility — Registro e governo privacy (bozza operativa per il titolare)
Revisione 05/12/2026. Non è attestazione di conformità, né autorizzazione ad attivare nuovi trattamenti. Non inserire dati degli iscritti, credenziali o incidenti reali nel repository. Conservare il registro definitivo e le evidenze in archivio riservato. Titolare e contatto: come nell'informativa pubblicata.

## Registro art. 30
Trattamenti ricorrenti: il numero ridotto di iscritti non esonera dal registro. Interessati: iscritti adulti, utenti autorizzati e amministratori. Accesso limitato per ruolo e scelta; responsabili/destinatari tecnici da verificare contrattualmente.

| Trattamento | Finalità/base | Dati e destinatari | Conservazione attuale / azione |
| --- | --- | --- | --- |
| Account | Erogazione art. 6.1.b | Identità, matricola, qualifica, email, hash password, OTP e sessioni; amministratori autorizzati, hosting e invio OTP | Necessità servizio; stabilire revisione inattivi, procedura cancellazione account e tempi log |
| Sicurezza | art. 6.1.f | Log e metadati accesso; operatori tecnici autorizzati | Inventariare log e durata; documentare bilanciamento |
| Calendario | Consenso | Turni, causali ordinarie, note e indennità; solo account, accesso tecnico necessario | Fino a revoca/cancellazione; controllare copie storiche e categorie particolari pregresse |
| Equipaggio | Consenso specifico | Nome/cognome e contesto operativo, destinatari verificati attivi; finestra corrente, nessun archivio autonomo | Calcolo alla richiesta; esclusione alla revoca, gate di rilascio invariato |
| Discussioni | Consenso | Testi, autore, data, qualifica, filigrana del lettore; ruoli ammessi | 30 giorni ultima risposta; verificare pulizia periodica, riferimenti e copie |
| Cambi / prospetto / reperibilità / Cc | Consensi distinti | Offerte, orari, riposi, identità, accordi privati e autorizzazione Cc | Fino a revoca/cancellazione, con effetti distinti; rivedere pratiche concluse e prove |
| Prove e avvisi | Accountability, obbligo dimostrare consenso e sicurezza | Versioni, impronte, scelte, letture; titolare e account interessato | Definire durata proporzionata e conservazione separata; niente riscrittura storica |

## Misure e rischi
- Esistenti da verificare in produzione: HTTPS, password con hash, OTP in registrazione, approvazione, ruoli e controlli API, cookie HttpOnly, archivio AES-256-GCM, cache pubblica separata, revoca, export. Nessuna promessa di anonimato o cifratura end-to-end.
- Rischi: accessi indebiti, credenziali condivise, abuso di ruolo, screenshot, dati particolari nelle note o copie pregresse, perdita o ripristino di vecchie scelte, trasferimenti internazionali. Minimizzare privilegi, verificare MFA degli amministratori dei fornitori, limitare accesso chiavi, rotazione credenziali in caso di incidente, verifica periodica delle autorizzazioni.
- Screening DPIA: prima dell'attivazione nominativa valutare sistematicità e combinazione di dati dei lavoratori, squilibrio di potere, eventuale monitoraggio e dati particolari. Documentare esito e motivazioni; se rischio elevato completare DPIA art. 35 prima dell'uso. Non presumere esenzione per numero ridotto di iscritti.
- Consenso: partecipazione effettivamente libera, nessuna conseguenza professionale o pressione; consultazione degli aderenti indipendente dalla propria scelta. Nessuna abilitazione automatica né migrazione dei consensi. Conservare l'informativa precedente e le impronte; non alterare le prove.

## Fornitori e trasferimenti — verifiche non concluse
Render, GitHub, Google/Gmail, OpenStreetMap: identificare entità contrattuale, ruolo, piano effettivo, DPA ove necessario (art. 28), subresponsabili, regioni, tempi di log/copie, trasferimenti e garanzie (artt. 44 ss.). Annotare esito, data, documenti e responsabilità. Non attribuire una copertura contrattuale non verificata. Informativa da aggiornare con garanzie effettive e modalità di accesso alle copie. Verificare anche la licenza del feed GTFS e l'attribuzione richiesta; il link generico alla fonte originale non sostituisce un credito obbligatorio.

## Procedura richieste e incidenti
Ricevere richieste al contatto privacy, registrare data, oggetto e scadenza in archivio riservato, verificare identità in modo proporzionato, rispondere entro un mese salvo proroga motivata nei termini GDPR. Non esportare dati di terzi. Documentare cancellazione, copie residue e ripristini.
In caso di incidente: limitare accessi e diffusione, preservare evidenze senza segreti, determinare dati e persone coinvolte, valutare rischio, documentare violazione e misure (art. 33.5). Notificare al Garante entro 72 ore dalla conoscenza salvo improbabilità del rischio; comunicare agli interessati senza ritardo se rischio elevato, salvo eccezioni art. 34. Non pubblicare incidenti personali nel repo.

## Gate residui
Titolare: confermare registro, basi e bilanciamento, piano conservazione e fornitori; verificare copie storiche e screening DPIA. Configurazione Render Equipaggio resta invariata. Nessuna nuova richiesta di consenso per una revisione editoriale a finalità invariate. Verificare licenze e attribuzioni prima di modificare fonti. Le destinazioni operative delle bozze email restano invariate.
Fonti: https://eur-lex.europa.eu/eli/reg/2016/679/oj ; https://www.garanteprivacy.it/registro-delle-attivita-di-trattamento ; https://www.edpb.europa.eu/documents/guideline/guidelines-052020-on-consent-under-regulation-2016679_en

## Verifiche e minimizzazione aggiuntive
- OTP: eliminazione delle richieste scadute all'avvio e nel ciclo di manutenzione già esistente (15 minuti mentre il processo è attivo), senza schema nuovo e senza cancellare account, consensi o calendari. La scadenza del codice resta quella originaria di 10 minuti; copie pregresse richiedono la procedura di bonifica.
- Hosting: configurazione verificata su Render, regione Oregon (Stati Uniti). DPA pubblicato e incorporato nei termini attuali (https://render.com/terms e https://render.com/dpa); conservare evidenza dei termini applicabili all'account, dei subresponsabili e delle garanzie di trasferimento. Non assumere che la regione del servizio limiti tutti i trattamenti.
- Google dichiara che Gmail e Drive consumer non dispongono di DPA: https://support.google.com/legal-help-center/answer/13885940?hl=en . Verificare ruolo effettivo e piano; se usato come responsabile, scegliere servizio con condizioni art. 28 appropriate. Non disattivare OTP prima del collaudo di un'alternativa.
- Separare codice pubblico e dati cifrati in archivio privato; confermare il repository effettivo nella configurazione senza esporre valori o credenziali. Progettare migrazione con verifica integrità, prova di ripristino, blocco delle scritture concorrenti e rollback; non eliminare copie o ruotare chiavi prima del recupero verificato. L'accessibilità di un blob cifrato non dimostra accesso in chiaro.
