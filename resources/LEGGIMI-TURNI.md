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
5. Fai commit e push dei CSV su GitHub; attendi il risultato verde di **Verifica applicazione**. Poi segui la normale pubblicazione GitHub/Render.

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
- In `shift-trips.csv` il `trip_id` deve comparire nel GTFS effettivamente pubblicato. Se cambiano le corse nel feed ufficiale, serve aggiornare anche il GTFS dell'app: compilare il solo CSV non basta a creare le nuove corse.
- `shift-allowances.csv`: `qualifica` = `captain`, `sailor`, `inspector`, `*`; `linea` e `codice` accettano `*`; `automatico=1` attiva la spunta, `0` la lascia manuale, `min_ore_retribuite` e in minuti. Date vuote = indennita permanente. Il buono pasto NON va nel CSV: resta calcolato dalle 6h30 retribuite nel codice.

## Controllo automatico e pubblicazione

Dopo ogni commit GitHub Actions esegue `shifts:check` e i test; non devi lanciare comandi locali. Le verifiche segnalano nome del file, riga e tipo di errore, senza cambiare i tuoi file. Se il risultato e rosso, correggi prima di pubblicare in produzione.

I vecchi prospetti in `resources/history/` restano disponibili; se aggiungi nuovi archivi `shift-catalog-*.csv` o `shift-trips-*.csv`, vengono letti senza scrivere date o nomi nel codice. Per gli aggiornamenti ordinari basta conservare piu versioni nello stesso CSV.

I turni personali gia salvati non vengono sovrascritti; per quelli futuri e possibile chiedere esplicitamente il riallineamento. Le assegnazioni barca-turno macchina rimangono nella PWA, separate dai CSV. Render deve eseguire un nuovo deploy per leggere i CSV pubblicati: se Auto Deploy non e attivo, il deploy resta manuale.
