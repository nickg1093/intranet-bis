# ALI Utility · aggiornamento della PWA

## Nome e identità
Nome completo e breve: ALI Utility. L’id, start_url e scope restano /; /sw.js resta lo stesso e i riferimenti locali degli account non vengono rinominati. Non viene creata una seconda applicazione. Le icone usano URL versione 3, necessari perché Chrome possa proporre la nuova identità.

## Comando Aggiorna app
Disponibile nella barra in alto, nell’area personale e nell’accesso. Chiede conferma prima di abbandonare la schermata: salvare prima le bozze. Si blocca durante un salvataggio, verifica il server, aggiorna la registrazione del service worker, attende l’attivazione e ricarica la pagina. Non modifica cookie, account, calendario, letture locali, consensi o database. Le altre schede non vengono navigate automaticamente.

Il controllo automatico è ogni cinque minuti soltanto mentre la pagina è visibile. Una nuova versione offre un popup “Aggiorna ora / Più tardi”, ispirato al sistema del progetto TPL Venezia, e un pulsante interno persistente; niente Web Push, suono o notifiche del dispositivo. Nessun download periodico delle icone. Il service worker conserva solo le risorse pubbliche, elimina esclusivamente le proprie cache precedenti e attiva un aggiornamento in attesa soltanto dopo il comando approvato dall’utente.

## Prima apertura e icona sul telefono
Per ricevere questo nuovo pulsante da una versione precedente occorre chiudere e riaprire la PWA connessa, oppure ricaricare una volta la pagina. Il popup non si sovrappone a privacy/consensi o a una casella in cui si sta digitando; viene proposto al massimo una volta per apertura, mentre il pulsante rimane disponibile. Nessuna navigazione forzata può proteggere le bozze di un codice vecchio che non gestisce il comando.

Nome e icona installati sono decisioni del browser/sistema: non esiste un comando web che ne imponga la sostituzione silenziosa. Su Chrome recente verificare il menu a tre punti > Verifica aggiornamento app (Review app update). Su iOS può servire rimuovere la web app e aggiungerla nuovamente da Safari. Non cambiare id, scope o start_url per aggirare questa conferma.

## Email e documenti
Le nuove email SMTP mostrano ALI Utility mantenendo l’indirizzo configurato. Anche il file google-apps-script/gmail-otp-bridge.gs usa ALI Utility: il ponte Gmail già pubblicato recepisce il nuovo testo soltanto dopo la pubblicazione di una nuova versione del relativo deployment Apps Script. La sola pubblicazione Render non aggiorna quel servizio esterno. Non occorre cambiare chiavi, URL o password.

L’informativa corrente riporta ALI Utility e versione 23/11/2026. Le prove storiche delle informative accettate restano immutabili nell’archivio; il sistema può richiedere la nuova presa visione/scelta perché il documento è versionato.

Riferimenti: https://developer.chrome.com/blog/improvements-to-web-app-updates ; https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/update ; https://web.dev/articles/service-worker-lifecycle .
