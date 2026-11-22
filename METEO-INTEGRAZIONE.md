# Integrazione Meteo laguna — 22/11/2026

Fonte: branch `feature/veporto-visibility`, commit `22c0f2d789ad802fa602c7b4190b3d9b7fc4dae8`.

Importati i quattro servizi delle fonti/storico, endpoint `visibility.routes.js`, quattro moduli browser e cinque suite di verifica. Integrati selettivamente dashboard, vista meteo, CSS, sprite SVG, avvio collector e tabella `meteo_observations`. Non importate modalità staging effimera, utente demo o alternativa alla chiave JWT. I CSV locali non vengono sostituiti.

Meteo è soggetto al login e alla presa visione dei dati operativi della nuova gestione Privacy. vePORTO è abilitato da `VEPORTO_ENABLED=true`, con JWT conservato solo sul server; CPSM e METAR sono fonti distinte. Lo storico conserva 48 ore; la vista iniziale mostra 3 ore. Le soglie di visibilità e vento sono avvisi informativi, non autorizzazioni operative. METAR aeroportuale e visibilità lagunare restano distinti.

Cache condivise per cinque minuti, richieste deduplicate e timeout. Risposte delle fonti limitate in streaming prima della decodifica. Il browser consulta il riepilogo ogni minuto quando serve e usa ETag per evitare il trasferimento di payload identici. La rotazione ogni cinque secondi della home è solo grafica, senza interrogazioni aggiuntive. Lo storico viene richiesto per la scheda aperta e raccolto dal server in modo indipendente dal browser, con consolidamento nel normale archivio cifrato. Il limite mensile di banda resta da monitorare su Render: non è un tetto imposto dal codice.

Il nuovo preload dei test isola database e credenziali prima degli import statici: i test dello storico meteo non devono mai scrivere nell'archivio personale locale.

Gli aggiornamenti futuri del branch vanno nuovamente confrontati: non sovrascrivere `database.js`, `app.js` o `security.js` con copie dello staging. Mantenere il ramo originale per lo sviluppo; non replicare il codice nel ramo cifrato dei dati.
