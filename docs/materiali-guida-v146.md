# Materiali documentali ALI Utility – v146

Riferimento: commit `85f223db2bb1c508d35b8ad063778f90807f8f30`, Live 8 dicembre 2026. Questa scheda non modifica PWA, permessi, database, GTFS o deployment.

## Materiali consegnati separatamente

| File | Destinazione prevista | Contenuto |
|---|---|---|
| ALI_Utility_Guida_Utenti.pdf | Area riservata utenti, dopo controllo finale | 57 pagine, 52 procedure; calendario e riepilogo ore, cambi, orari/equipaggi, transiti, flotta, discussioni, consensi, altre aree |
| ALI_Utility_Guida_Admin.pdf | Solo amministratori autorizzati | 29 pagine, 25 procedure; assegnazioni, fasce, gestione utenti, permessi, segnalazioni, GTFS e documenti |
| ALI_Utility_Catalogo_Screenshot.zip | Archivio di lavoro riservato | 123 originali univoci; indice HTML/CSV/JSON con ID, percorso, pubblico previsto, stato, versione, workflow e SHA-256 |
| ALI_Utility_Infografica.png | Condivisione informativa | 1080 × 1920, logo originale e 6 funzionalità, incluso Riepilogo ore |
| ALI_Utility_Sorgenti.zip | Archivio documentale riservato | Testi, script di impaginazione, logo e riferimenti alle schermate |

## Provenienza e limiti

Le immagini sono selezionate dagli artefatti originali dei collaudi browser dell'ultimo push v146; nessuna interfaccia è stata ridisegnata. I dati dei test sono dimostrativi. Le guide sono una prima edizione documentale da validare ripetendo le operazioni, non il risultato di una nuova esecuzione end-to-end integrale.

- [Dettaglio corsa browser](https://github.com/nickg1093/intranet-bis/actions/runs/48129485306)
- [Audit UX browser](https://github.com/nickg1093/intranet-bis/actions/runs/48129485448)
- [Audit completo controlli browser](https://github.com/nickg1093/intranet-bis/actions/runs/48129485183)
- [Cambi turno browser](https://github.com/nickg1093/intranet-bis/actions/runs/48129485377)
- [Permessi browser](https://github.com/nickg1093/intranet-bis/actions/runs/48129485274)
- [Documenti e accesso browser](https://github.com/nickg1093/intranet-bis/actions/runs/48129485333)
- [Guida e notifiche documenti browser](https://github.com/nickg1093/intranet-bis/actions/runs/48129485101)

Prima della pubblicazione completare le schermate di esito di R/RC, risposta e accettazione e verifica dei due calendari per ogni percorso dei cambi; scheda barca selezionata e transito non verificabile; assegnazione iniziale, sostituzione da inizio servizio e confronto prima/dopo sulla stessa corsa; approvazione utente e importazione GTFS concluse. Verificare anche la copertura di tutte le viste e dei ruoli. Non inventare schermate assenti.

## Distribuzione protetta

Non inserire il PDF Admin, il catalogo misto o i sorgenti amministrativi in `public/` o in una raccolta accessibile a tutti gli utenti approvati. Conservare separatamente i file fino alla verifica di un controllo di lettura lato server per ruolo sul singolo documento. Un link nascosto nella grafica non è un controllo di accesso. Per la guida utenti verificare l'accesso alla raccolta Documenti utili e la pubblicazione/notifica. Nessun caricamento, deploy o modifica dell'app è previsto per questa consegna.

Per la guida integrata vedere [catalogo delle procedure](../public/js/guide-catalog.js) e [matrice di copertura](guide-coverage.md).
