# Guida rapida — modifica i CSV e pubblica

Il sistema **non interpreta fotografie**, non importa prospetti automaticamente e non richiede di modificare JavaScript. I dati strutturali vivono soltanto nei CSV.

## Cosa modificare

| File | A cosa serve | Quando modificarlo |
| --- | --- | --- |
| `shift-catalog.csv` | Turno, orario, ore retribuite, turno macchina | Quando cambia il prospetto |
| `shift-trips.csv` | Corse GTFS, tratti e cambi equipaggio | Solo quando cambiano i collegamenti con le corse |
| `shift-allowances.csv` | Indennita per qualifica, turno, linea e validita | Solo quando cambiano le indennita |

**Le barche si assegnano ogni giorno dalla PWA** ai codici turno macchina; non scrivere i nomi delle barche nel CSV. Non inserire dati dei colleghi.

### Esempio: nuovo orario LAA1 dal 01/12/2026

1. Apri `shift-catalog.csv`. Trova la riga LAA1 attualmente valida.
2. Se il vecchio turno scade il 30/11/2026, imposta `valido_al=30/11/2026`.
3. **Copia** la vecchia riga, aggiorna gli orari e imposta `valido_dal=01/12/2026`; lascia `valido_al` vuoto se senza scadenza.
4. Tocca `shift-trips.csv` solo se cambiano le corse o i cambi. Una associazione GTFS invariata puo attraversare due versioni consecutive dello stesso turno.
5. Fai commit e push dei due CSV su GitHub, preferibilmente insieme. In Actions consulta **Aggiorna GTFS Alilaguna** e il rapporto. Non serve un deploy di codice per i successivi aggiornamenti dei dati.

Esempio **inventato, non un orario reale**:
```csv
linea;codice;inizio;fine;ore_retribuite;turno_macchina;pontile_cambio;cavana;attivita;valido_dal;valido_al;fonte
Arancio;LAA1;06:15;12:45;06:30;LAA0;Salute;San Marco;;01/12/2026;;prospetto nuovo
```

## Regole di compilazione

- **Non cambiare l'intestazione**, usa il separatore `;`, senza punti e virgola nei valori.
- `valido_dal` / `valido_al`: data `GG/MM/AAAA` o `AAAA-MM-GG`. Entrambe vuote = permanente, una sola compilata = periodo aperto.
- Due versioni dello stesso codice turno non possono avere giorni sovrapposti. Conserva i vecchi turni nei CSV: lo storico resta consultabile.
- `inizio`, `fine`, `ore_retribuite` in `HH:MM`; oltre mezzanotte usa ad esempio `00:20` come ora finale. Le ore retribuite non possono superare la durata.
- `linea` non e limitata ad Arancio/Blu (es. `20`, `5.1`, `Gite`). Codici turno in maiuscolo, 1–32 caratteri alfanumerici.
- `turno_macchina` indica un codice (es. `LAA0`), **non** la barca. I campi pontile, cavana e attivita possono rimanere vuoti.
- Per i servizi che **non hanno corse nel GTFS**, compila solamente `shift-catalog.csv`. Non inventare `trip_id`.
- In `shift-trips.csv` il `trip_id` deve comparire nel GTFS effettivamente pubblicato. Se cambiano le corse, usa i nuovi `trip_id` dell'inventario `ali-seasonal-corse.csv` allegato al workflow. Il GTFS viene acquisito e convertito automaticamente; il CSV non crea corse.
- `shift-allowances.csv`: `qualifica` = `captain`, `sailor`, `inspector`, `*`; `linea` e `codice` accettano `*`; `automatico=1` attiva la spunta, `0` la lascia manuale, `min_ore_retribuite` e in minuti. Date vuote = indennita permanente. Il buono pasto NON va nel CSV: resta calcolato dalle 6h30 retribuite nel codice.

## Cambio stagionale: cosa fare

1. Quando arriva l'avviso del nuovo GTFS, apri GitHub → Actions → **Aggiorna GTFS Alilaguna**. Nel riepilogo trovi i periodi effettivi, i feed selezionati e gli esiti; negli artefatti trovi il rapporto e l'inventario delle corse con ID, direzioni, fermate e orari.
2. Aggiorna `resources/shift-catalog.csv` e `resources/shift-trips.csv`, delimitando le vecchie validità e aggiungendo le nuove righe. Aggiorna `shift-allowances.csv` solo se cambiano le regole.
3. Carica i file su main senza cambiare intestazioni o separatore. L'azione riparte anche se ne cambia uno solo.
4. Leggi il rapporto: **valid** = pacchetto pubblicabile; **waiting** = feed del periodo non ancora disponibile; **error** = correggere file e riga indicati; **waiting-open** = coda di un periodo aperto non ancora verificabile. L'ultima coppia coerente resta attiva nelle sue date.
5. Il riepilogo deve confermare il consumo su Render del manifest atteso. In caso contrario l'aggiornamento non è verificato: controlla il workflow e gli avvisi amministrativi. Il lettore controlla i dati ogni cinque minuti.

## Come funziona

Il workflow quotidiano (04:23 UTC, riserva 05:47 UTC) scarica lo ZIP ufficiale; Render può effettuare un recupero indipendente da Actions. Il motore valida le tabelle e deduplica per SHA-256. Le versioni normalizzate e i pacchetti CSV immutabili sono nel ramo `seasonal-data`; il manifest è l'unico puntatore di pubblicazione. Il feed incorporato nel codice è solo il bootstrap documentato 28/10/2026–30/04/2027. Non modificarlo a mano.

In Orari → Partenze / Mappa scegli la data di servizio. Una nuova decorrenza ufficiale successiva prende precedenza solo nel suo intervallo; le sovrapposizioni non dimostrabili conservano il feed già verificato e producono un avviso. Non si presume che la versione o gli ID più recenti siano giusti per ogni giorno. Le corse oltre 24:00 appartengono alla data di servizio precedente; il calendario applica anche le eccezioni festive.

Il GTFS può essere pubblicato senza il nuovo prospetto: orari e mappa restano consultabili; le associazioni operative assenti non sono inventate. In assenza di servizio programmato non si confonde il giorno vuoto con un feed non disponibile. La consultazione nominativa dell'equipaggio resta soggetta ai permessi e alla giornata di servizio consentita.

## Recupero amministrativo

Dall’app: Gestione utenti → Strumenti di servizio → Aggiornamento GTFS. «Verifica aggiornamenti» controlla direttamente la fonte. In alternativa «Seleziona ZIP» (file ufficiale, max 5 MB), «Verifica file» e «Importa GTFS»: controlla date, corse, fermate, conflitti ed esito CSV prima di confermare entro dieci minuti. La verifica non modifica l’archivio. Una pubblicazione concorrente richiede una nuova verifica. Il nuovo archivio validato si attiva nelle sue date senza deploy. Vedi [la procedura completa](../GTFS-RECUPERO.md).

Actions → Aggiorna GTFS Alilaguna → Run workflow:
- `update`: ripete il controllo della fonte e dei CSV.
- `import`: carica `alilaguna.zip` sul ramo `gtfs-inbox`, quindi specifica lo SHA del commit nel campo `import_commit`; si pubblicano solo dati verificati, senza deploy.
- `approve`: solo con evidenza ufficiale della decorrenza, specifica hash, data iniziale e finale di un feed archiviato.
- `rollback`: specifica un commit precedente del ramo dati. Il manifest torna alla selezione e al pacchetto validi, gli oggetti restano archiviati; l'automatismo si sospende.
- `resume`: riprende la pubblicazione dopo avere verificato la fonte e corretto i CSV.

Non riscrivere gli archivi esistenti o cancellare le righe storiche. I turni personali, le assegnazioni di barche e i dati salvati non sono modificati dal lettore. Non usare il vecchio comando `gtfs:apply` per sostituire il bootstrap.

## Flotta e indennità

Anche `boats.csv` (ed eventuale `boats.columns.json`) viene pubblicato automaticamente senza deploy, separatamente dal pacchetto turni. `shift-allowances.csv` è già parte del pacchetto turni e viene ricaricato insieme al catalogo. Non modificare direttamente `seasonal-data`. Le colonne aggiuntive della flotta non richiedono un JSON di configurazione; le nuove regole di indennità si applicano secondo date e condizioni definite nel CSV. Riaprire la sezione dopo che il workflow ha confermato il consumo su Render.

Nelle segnalazioni e nella loro approvazione in app, `valido_dal` e `valido_al` sono facoltativi come nel CSV. Un estremo vuoto non impone alcun limite in quella direzione; entrambi vuoti significano validità senza limiti. Restano i controlli di sovrapposizione e di cambi turno futuri già attivi.
