# Notifiche Intranet Navigazione

Questa implementazione usa il sistema Web Push di `TPL-Venezia/push.js`, adattato per Node.js ESM, per account autenticati e database persistente cifrato.

## Cosa vede il collega

La **campanella** nella barra principale apre il centro notifiche. In **Scegli quali notifiche ricevere** può impostare:

- **Risposte ai miei messaggi**: attivo per impostazione iniziale, per comandanti e ispettori che hanno accettato le condizioni delle discussioni.
- **Nuovi messaggi delle imbarcazioni**: `Nessuna`, `Solo preferite` (predefinito) o `Tutte`. Aggiungere una barca ai Preferiti dalla sua scheda.
- **Turni macchina**: avvisi su assegnazioni aggiunte, modificate, rimosse o copiate; inizialmente disattivati, attivabili da chiunque.
- **Nuovi utenti da approvare**: solo amministratori; inizialmente attivo.
- La lettura di una discussione può segnare come lette le relative notifiche. I messaggi non vengono riportati nelle push esterne.

Le notifiche **interne** funzionano anche se le push non sono state attivate. Si aggiornano all'apertura, al ritorno in primo piano e periodicamente quando la PWA è visibile.

## Come attivare le push sul telefono

Aprire la campanella, espandere **Scegli quali notifiche ricevere**, selezionare le preferenze e salvare. Quindi toccare **Attiva su questo dispositivo** e concedere il permesso richiesto dal sistema.

- Android: browser compatibile e PWA servita in HTTPS.
- iPhone/iPad: aggiungere prima il sito alla schermata Home; aprire la PWA installata.
- È possibile disattivare il singolo dispositivo senza perdere gli avvisi interni. Il logout rimuove l'iscrizione attiva del dispositivo.
- Se l'autorizzazione è negata, occorre modificarla nelle impostazioni del telefono/browser.

## Configurazione Render (solo quando l'integrazione è collaudata)

Generare una coppia di chiavi **nuova, diversa da Venezia TPL**, eseguendo sul proprio PC `node scripts/generate-vapid.mjs`. Impostare nel servizio **Intranet Navigazione** tramite Environment:
- `VAPID_PUBLIC_KEY` = la chiave pubblica generata.
- `VAPID_PRIVATE_KEY` = la chiave privata generata (segreta).
- `PUSH_CONTACT` = `mailto:...` con un indirizzo reale e gestito dall'amministratore; in alternativa Render espone `RENDER_EXTERNAL_URL`, utilizzato come subject VAPID.

Non usare chiavi temporanee a ogni deploy: tutte le sottoscrizioni diventerebbero invalide. Non registrare chiavi su GitHub, in chat, nei log, nel frontend o negli archivi pubblici. Per disabilitare l'invio push, rimuovere le chiavi VAPID dal servizio: le notifiche interne continuano a funzionare.

## Sicurezza, dati e affidabilità

- Notifiche destinate soltanto a utenti verificati, approvati e attivi.
- La chat richiede anche la qualifica e l'accettazione delle condizioni relative alle discussioni.
- Le push mostrano solo una breve descrizione generica, non contenuto, nomi o matricole.
- I destinatari sono selezionati in base alle preferenze; stesso evento + account non genera doppioni.
- Le iscrizioni push del telefono sono conservate in SQLite e incluse nel backup già cifrato dell'Intranet; non sono inviate a Venezia TPL.
- Massimo cinque dispositivi e 200 notifiche per account, per limitare l'occupazione.
- Gli endpoint push sono limitati ai provider riconosciuti, sempre in HTTPS, senza redirect.
- Stato, letture e preferenze sono personali e accessibili soltanto tramite la sessione autenticata.
- La revoca delle discussioni elimina le notifiche ad esse collegate; la disattivazione account rimuove tutte le relative iscrizioni push.
- La consegna di Web Push dipende dal provider (Google, Apple, ecc.) e dalle impostazioni del dispositivo; non è una garanzia di recapito.
- La PWA rimane completamente utilizzabile senza configurare VAPID.
- Non modificare mai il branch cifrato `intranet-encrypted-data` durante i test. Prima di attivare in produzione eseguire backup verificabile e test della migrazione.

## Test

`npm ci && npm test && npm run shifts:check`. Verificare inoltre la UI su Android e iOS, permesso iniziale/negato, logout, approvazioni amministratori, preferenze, navigazione da una push e persistenza dopo un riavvio.
