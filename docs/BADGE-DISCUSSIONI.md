# Badge locali — Intranet Navigazione

- La campanella e il centro notifiche sono rimossi, così come permessi, VAPID, push, avvisi esterni e preferenze.
- L'icona Discussioni in alto e il tab Flotta mostrano il numero delle imbarcazioni con nuovi messaggi di colleghi.
- Il badge Gestione utenti continua a segnalare agli amministratori gli account da approvare, senza modifiche.
- I messaggi precedenti alla prima attivazione non sono considerati nuovi. Aggiornamento quando l'app è aperta, ritorna in primo piano e ogni 30 secondi quando visibile.
- Stato di lettura esclusivamente locale, distinto per account e imbarcazione: non sincronizzato fra dispositivi né scritto nel database cifrato.
- Solo Comandanti e Ispettori che hanno accettato le condizioni delle discussioni possono vedere il badge.
- Lo storico dei cambi turno macchina e i precedenti miglioramenti UX restano attivi.

Cambiare solo `feature/personal-notifications-push` e non `main`, `intranet-encrypted-data` o Render.
