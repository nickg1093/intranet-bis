# Filigrana Discussione — 22/11/2026

Il pattern ora varia deterministicamente posizione, inclinazione, scala e opacità a partire dal fingerprint del token. Due bande riservate, sopra e sotto la cronologia, mantengono leggibili matricola e codice di consultazione. La densità non costituisce resistenza dimostrata a ritocchi AI; testi e controlli restano leggibili. Il canvas è limitato a 3 milioni di pixel. La superficie marcata resta esclusivamente `.discussion-history`, con il compositore esterno e non marcato.

Aggiornamento Discussione: la superficie marcata ora comprende tutto il pannello della chat e il testo, con strati incrociati e matricola. Una chat per barca, ordine cronologico, risposte collegate e compositore nella pagina. Aggiornamento ogni 15 secondi solo se la chat è aperta e la pagina visibile; nessuna notifica esterna o push. La notifica nella chat segnala nuovi messaggi se la vista non è in fondo. Il contenuto di ciascuna catena scade 30 giorni dopo l'ultima risposta, comprese le risposte annidate; la cronologia cifrata GitHub ha conservazione separata. La densità non garantisce resistenza alla rimozione AI.

Stack: Express e JavaScript modulare, Canvas 2D e Web Crypto. Il modulo `public/js/report-watermark.js` viene montato soltanto nella cronologia della Discussione della barca scelta in Flotta. Non viene applicato a marea, orari, calendario, login o area personale. Il mascheramento in background e i blocchi mirati di copia sono separati nel modulo `content-guard.js`; vedi `SECURITY-CONTINUITY.md` per perimetro e limiti.

L'endpoint autenticato `/api/chat/watermark` è limitato a comandanti e ispettori. Genera un codice HMAC da account, ora UTC e sessione, e un token JWT firmato con issuer dedicato. La risposta non è memorizzabile in cache. Nome, cognome ed email non vengono salvati in nuovi registri o inviati a terzi. Compaiono però nelle acquisizioni dello schermo: aggiornare l'informativa per questo scopo di tracciabilità. La chiave non arriva al browser.

## Pattern e verifica

Testi inclinati e sfalsati ripetono identità, email, matricola, codice e ora, con opacità contenuta e variazioni derivate dal token. Le tessere ripetono i primi 64 bit di SHA-256 del token. Ogni bit è una coppia di posizioni orizzontali: sinistra = zero, destra = uno. La tessera contiene 16 colonne e 4 righe, passo 5 pixel CSS; si ripete ogni 80 pixel in orizzontale e 48 in verticale, con origine a 4 pixel. Il pattern non è cifratura né steganografia robusta.

Per un confronto serve conservare il token candidato in modo riservato; il client lo tiene solo durante il montaggio. Dopo avere allineato una tessera dell'immagine al passo originale, si estraggono i 64 bit dalle posizioni dei punti e si passano a `compareFingerprint(bits, token)`. Un valore 1 indica coincidenza integra; non esiste una soglia probatoria validata. Non è implementata identificazione automatica da screenshot sconosciuti, correzione geometrica o resistenza dimostrata a JPEG/AI. Il server può verificare la firma del token tramite POST `/api/chat/watermark/verify`, riservato agli amministratori autorizzati alla chat. Il codice breve visibile da solo non contiene il token e non consente decodifica automatica dell'utente.

ResizeObserver e MutationObserver ridisegnano su dimensioni, tema, nuovi messaggi e rimozione del canvas. Uscendo vengono scollegati, i canvas eliminati e i deterrenti copia/selezione rimossi. Non ci sono animazioni o polling dedicati. Un utente con controllo del browser può disabilitare JavaScript, osservatori o stili: nessuna resistenza assoluta a DevTools, screenshot, registrazioni o inpainting è possibile. La dispersione aumenta solo la quantità di immagine da ritoccare.

## Allegati futuri

`composeReportImage(blob, identity)` produce un JPEG marcato e limita la superficie a 16 megapixel. È una funzione client, non un canale di caricamento. Prima di distribuire allegati reali, produrre sul server le derivate personalizzate e non esporre URL di originali; verificare autorizzazione anche sul download, usare no-store e rimuovere metadati EXIF. La composizione client da sola non protegge un originale già ricevuto.

## Verifiche da eseguire

- Entrare/uscire da Segnalazioni: nessun canvas o blocco copia nel resto dell'app; textarea e navigazione da tastiera utilizzabili.
- Tema chiaro/scuro, smartphone, zoom 200%, testi lunghi: contrasto e leggibilità senza coprire controlli.
- Aggiunta messaggi, cambio barca, ridimensionamento e rimozione manuale canvas: rigenerazione senza cicli o consumo CPU continuo.
- Screenshot originale, ritaglio, JPEG e ridimensionamento: confrontare identità leggibile e bit rimasti, documentando gli insuccessi.
- Ritocco AI: valutare perdita del pattern e artefatti; non presumere recuperabilità o attribuzione certa.
- Account marinaio o non autenticato: endpoint filigrana e messaggi negati.
- Verificare heap e osservatori dopo ripetuti ingressi/uscite; nessun polling aggiuntivo o persistenza in service worker.
