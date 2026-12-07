# Schede imbarcazioni da CSV

Il file operativo rimane `resources/boats.csv`, modificabile manualmente.
La revisione del software non modifica questo file né gli altri CSV operativi.
In produzione il workflow Aggiorna GTFS Alilaguna pubblica un pacchetto flotta immutabile e il server lo acquisisce ogni 5 minuti senza deploy. L'importazione avviene in transazione anche a server già avviato. In locale il CSV è importato all'avvio. Un riavvio in produzione non sovrascrive i dati ripristinati con il CSV di un vecchio deploy. Nessuna riga viene eliminata
dal database per la sola assenza dal CSV: restano ID e collegamenti a preferiti,
discussioni e assegnazioni.

## Campi operativi

`nome` e `portata_passeggeri` sono obbligatori. Restano tipizzati `targa`,
`equipaggio`, `tronchetto`, `scomenzera` e `guglie`; le tre soglie ammettono
anche i nomi storici `soglia_tronchetto_cm`, `soglia_scomenzera_cm` e
`soglia_guglie_cm`. Celle vuote significano dato assente, mai zero implicito.
Le regole nautiche utilizzano esclusivamente questi campi operativi.

Il nome identifica la riga esistente. Per rinominare un'unità conservandone
l'identificativo, aggiungere la colonna facoltativa `id` e compilare l'ID
esistente. Un ID sconosciuto o duplicato viene rifiutato; per una nuova unità
lasciare l'ID vuoto. Un conflitto annulla l'intero aggiornamento dei dati.

## Colonne supplementari

Ogni altra intestazione viene riconosciuta senza modifiche al codice. Le chiavi
usano minuscole e spazi sostituiti da `_`; l'etichetta conserva l'intestazione.
I dati sono memorizzati in `boats.attributes_json`, esposti come `attributes`
dalle API e mostrati nella scheda con nodi di testo, senza HTML interpretato.
Una colonna descrittiva chiamata per esempio `nuova_soglia` non diventa una
nuova regola di transito.

Senza configurazione i valori supplementari restano testo, per conservare
codici, zeri iniziali e significato. Per etichette, tipi, unità, ordine e visibilità
aggiungere il file facoltativo `resources/boats.columns.json`:

```json
{
  "lunghezza": {"label":"Lunghezza", "type":"number", "unit":"m", "order":1},
  "radio_vhf": {"label":"Radio VHF", "type":"boolean", "order":2},
  "nota_interna": {"type":"text", "visible":false}
}
```

Tipi: `text`, `number`, `integer`, `boolean`, `date`. I numeri accettano virgola
o punto decimale. I booleani accettano sì/si/yes/true/1 e no/false/0. Le date
usano ISO `AAAA-MM-GG` nel CSV; l'interfaccia le mostra in formato italiano.
Le celle vuote restano `null` e non occupano spazio nella scheda. `visible:false`
esclude il dato dalla normale API flotta; non costituisce una cassaforte per
segreti: mantenere il CSV privo di dati personali e credenziali.

Per ciascuna riga importata, modificare o rimuovere una colonna sostituisce
coerentemente gli attributi salvati. L'importazione identica non riscrive il DB.
Sono accettati UTF-8 con o senza BOM e UTF-16 LE con BOM; gli encoding non
UTF-8 senza BOM producono un errore anziché corrompere silenziosamente i nomi.
Separatore riconosciuto dall'intestazione: punto e virgola, virgola o tab.
Usare virgolette CSV per separatori o righe multiple dentro una cella.
Intestazioni duplicate, virgolette aperte, celle in eccesso e valori non validi
vengono rifiutati prima di aggiornare le righe.

Esempi completi: `boats.example.csv` e `boats.example.columns.json`.
Verifica: `npm test`, inclusi test di migrazione, rollback, rinomina, rimozione
di colonne, isolamento delle soglie, ID e riferimenti.

## Aggiornamento remoto

Modificare soltanto `resources/boats.csv` ed eventualmente `resources/boats.columns.json` su `main`. Il workflow valida separatamente flotta e turni, pubblica `fleet-manifest.json` e l'oggetto verificato su `seasonal-data`. Un errore mantiene il pacchetto precedente e genera una segnalazione; un errore nelle associazioni dei turni non blocca un pacchetto flotta valido. Il lettore verifica dimensione e SHA-256 prima della transazione SQLite e non elimina imbarcazioni o riferimenti. Riaprire Flotta per aggiornare la scheda. `/healthz` espone `X-ALI-Fleet-Revision` e `X-ALI-Fleet-Id`. Il JSON di configurazione è facoltativo; senza di esso le nuove colonne sono testo.
