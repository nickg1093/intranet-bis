# Gestione privacy — 22/11/2026

## Aggiornamento di informative e prova delle scelte

Le nuove decisioni collegano la sintesi per finalità all'hash dell'informativa completa. `privacy_notice_documents` conserva una copia per hash, esportabile con le prove dell'interessato. I dialoghi mostrano riferimenti normativi e testo completo prima della scelta; il server rifiuta hash o versioni non correnti. Non vengono alterate le prove anteriori per attribuire retroattivamente testi nuovi. Dopo un aggiornamento, l'utente può revocare il consenso precedente e i dati associati anche senza accettare la nuova versione; la perdita della qualifica professionale non blocca la revoca della Discussione. Le istruzioni complete di audit, continuità e verifica sono in `SECURITY-CONTINUITY.md`.

## Implementato

Scelte per finalità con testo/versione/hash e data nel database cifrato, nessuna accettazione automatica degli account precedenti. Consensi separati Calendario e Discussione. Avvertenze operative e amministrative sono prese visione, non consensi GDPR. Controllo API per ogni richiesta; la sola chiusura del dialogo non abilita la funzione. Revoca con conferma esplicita degli effetti sui dati attivi; esportazione personale autenticata e senza cache. Causali particolari rimosse dalla raccolta; migrazione attiva a Assenza generica. Le note libere possono comunque contenere dati particolari: informare gli utenti e gestire le richieste, senza presumere anonimizzazione.

## Decisioni organizzative che il codice non può certificare

- Confermare che Nicolò Giada sia effettivamente il titolare: la qualifica deriva dalle decisioni su finalità e mezzi, non dal nome indicato nell'informativa. Definire autorizzazioni degli amministratori e istruzioni di riservatezza.
- Validare le basi indicate per il servizio richiesto, i consensi liberi e il bilanciamento sicurezza. L'indipendenza dall'azienda deve essere reale; non usare l'app per controllo dei lavoratori.
- Verificare per gli account effettivi DPA/condizioni di Render, GitHub e Google. Un Gmail personale non equivale automaticamente a un contratto Workspace. Controllare regioni, trasferimenti, subprocessori e garanzie applicabili; non assumere conformità dalla sola cifratura.
- Stabilire e attuare tempi documentati per account disattivati, OTP scaduti, prove di scelta e log. Le prove non devono essere conservate senza limite: motivare il periodo necessario per accountability/difesa diritti con consulenza adeguata.
- Definire una finestra massima per backup e cronologia GitHub. Ogni snapshot cifrato è ancora un dato personale per chi possiede la chiave. La pulizia del database attivo NON cancella blob/commit precedenti. Il distacco della cronologia su revoca è stato autorizzato dal titolare ed è serializzato con la persistenza; non estenderlo ad altri rami. Il distacco non sostituisce la verifica degli oggetti rimasti e delle copie esterne, anche con supporto GitHub ove necessario.
- Tenere registro dei trattamenti proporzionato, inventario accessi e chiavi, procedura per richieste degli interessati e incidenti. Valutare obblighi di notifica all'autorità entro 72 ore da conoscenza di un data breach ove dovuta; documentare anche la valutazione di non notifica.
- Valutare necessità di DPIA/DPO in base ai trattamenti effettivi; non dedurla dal solo numero di utenti. Fare verificare documenti e trattamento da un professionista privacy: nessuna schermata elimina responsabilità di legge.

## Procedura per revoche/cancellazioni

Il titolare ha autorizzato esplicitamente la sostituzione della cronologia del solo ramo `intranet-encrypted-data` su ogni revoca. Il server salva prima il database attivo ripulito, quindi crea un commit senza parenti con lo stesso snapshot corrente, verifica che la testa non sia cambiata e aggiorna soltanto quel riferimento. Le operazioni sono serializzate con la persistenza. `privacy_erasure_jobs` registra la richiesta e lo stato `provider_cleanup_required` dopo il distacco verificato. Nessuno stato equivale a certificazione di oblio completo. Il proprietario deve verificare gli altri riferimenti e richiedere ove necessario la bonifica degli oggetti al fornitore; non è disponibile una API GitHub che garantisca la cancellazione fisica di ogni blob. I backup locali scaricati vanno gestiti separatamente. Il modello resta a singola istanza scrivente; non avviare repliche che possano ripristinare uno snapshot precedente.

La revoca registra la decisione e rimuove dati attivi per la funzione. Esportare su richiesta PRIMA di cancellare. Identificare richieste pendenti, copie locali e backup separati; impedirne l'uso ordinario e includerli nel ciclo di cancellazione definito. Prima di ripristinare uno snapshot, riapplicare le revoche e cancellazioni successive, altrimenti si reintroducono dati rimossi. Verificare l'esito senza stampare contenuti personali nei log.

## Fonti ufficiali consultate

- GDPR: https://eur-lex.europa.eu/eli/reg/2016/679/oj/?locale=it — articoli 5, 6, 7, 9, 12–22, 28, 30, 32–35 e 44 e seguenti.
- Garante: https://www.garanteprivacy.it/web/guest/home/docweb/-/docweb-display/docweb/8981258
- EDPB: https://www.edpb.europa.eu/documents/guideline/guidelines-052020-on-consent-under-regulation-2016679_en
- Codice Privacy: https://www.garanteprivacy.it/codice — D.Lgs. 196/2003, modificato dal D.Lgs. 101/2018; artt. 2-quaterdecies e 122.
- Cookie e strumenti di tracciamento: https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9677876 — Linee guida 10 giugno 2021.
- Render DPA: https://render.com/dpa
- GitHub privacy: https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement
- Google privacy: https://policies.google.com/privacy?hl=it
- OSMF: https://osmfoundation.org/wiki/Services_and_tile_users_privacy_FAQ

Questa documentazione descrive le misure e le verifiche ancora necessarie; non è una certificazione o un parere legale individuale.
