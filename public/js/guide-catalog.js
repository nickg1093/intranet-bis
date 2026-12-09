export const guideGroups = [
  {
    "id": "accesso",
    "title": "Primo accesso",
    "view": "login",
    "entries": [
      {
        "id": "accesso-login",
        "title": "Accedere all’app",
        "access": "guest",
        "purpose": "Entrare nell’area riservata.",
        "path": "Schermata di accesso",
        "steps": [
          "Compila «Matricola aziendale» e «Password».",
          "Usa «Accedi».",
          "Se non hai un account scegli «Registrati»."
        ],
        "after": "Dopo l’approvazione accedi alla Home o alla destinazione richiesta.",
        "note": "Controlla «Mostra password» se necessario; non esiste un recupero autonomo in questa schermata. Chiedi assistenza all’amministratore.",
        "anchor": "#form-login"
      },
      {
        "id": "accesso-register",
        "title": "Registrare e verificare l’account",
        "access": "guest",
        "purpose": "Richiedere un account personale.",
        "path": "Accesso → Registrati",
        "steps": [
          "Compila i dati personali richiesti e leggi l’informativa.",
          "Usa «Invia codice via email».",
          "Inserisci il «Codice di sicurezza» e usa «Conferma Registrazione». Se non ricevi l’email, apri «Non ricevi il codice?» e comunica il riferimento a un amministratore che conosci.",
          "Attendi l’approvazione."
        ],
        "after": "La verifica tramite codice, anche assistita, non equivale ancora all’approvazione.",
        "note": "Controlla la cartella spam; se hai dimenticato la password rivolgiti all’amministratore.",
        "anchor": "#show-register"
      },
      {
        "id": "accesso-welcome",
        "title": "Orientarsi al primo ingresso",
        "access": "member",
        "purpose": "Leggere gli avvisi e scegliere in autonomia.",
        "path": "Primo accesso → Home",
        "steps": [
          "Leggi «Informazioni sull’app» e usa «Continua».",
          "Leggi la presa visione operativa quando proposta.",
          "Apri la sezione che ti serve."
        ],
        "after": "La Home mostra le aree disponibili; le scelte privacy regolano l’accesso alle funzioni interessate.",
        "note": "Il progetto è indipendente. La guida non attiva consensi.",
        "anchor": "#dashboard"
      },
      {
        "id": "accesso-recover",
        "title": "Recuperare l’accesso",
        "access": "guest",
        "purpose": "Risolvere i problemi di accesso senza creare un secondo account.",
        "path": "Schermata di accesso",
        "steps": [
          "Controlla matricola e password con «Mostra password».",
          "Leggi il messaggio restituito da «Accedi».",
          "Se non ricordi la password o l’account non è attivo, chiedi all’amministratore di verificare la situazione."
        ],
        "after": "Non c’è un recupero password autonomo nella pagina di login.",
        "note": "Se hai ancora accesso, modifica la password in Area personale con verifica via email o assistita.",
        "anchor": "#form-login"
      }
    ]
  },
  {
    "id": "home",
    "title": "Home",
    "view": "home",
    "entries": [
      {
        "id": "home-navigation",
        "title": "Orientarsi e cambiare sezione",
        "access": "member",
        "purpose": "Trovare una funzione e tornare al punto di partenza.",
        "path": "Home → scheda",
        "steps": [
          "Tocca la scheda della sezione.",
          "Usa «Indietro» per risalire al contesto precedente; chiudi prima l’eventuale dettaglio.",
          "Usa «Home» per ritornare alle schede.",
          "In «Altre azioni» trovi «Guida all’uso»."
        ],
        "after": "Resti nella PWA, salvo il collegamento esterno Venezia TPL.",
        "note": "La campanella apre Notifiche. Nei dettagli usa Chiudi o Esc.",
        "anchor": "#dashboard",
        "tour": [
          [
            "#dashboard",
            "Scegli una scheda della Home."
          ],
          [
            "#nav-more summary",
            "Qui trovi i comandi generali."
          ]
        ]
      },
      {
        "id": "home-custom",
        "title": "Personalizzare la Home",
        "access": "member",
        "purpose": "Riordinare le schede.",
        "path": "Home → Personalizza home",
        "steps": [
          "Apri «Personalizza home».",
          "Usa Sposta su e Sposta giù o trascina le schede.",
          "Usa «Salva ordine»."
        ],
        "after": "L’ordine salvato è associato all’account.",
        "note": "Puoi raggiungere la funzione anche da Area personale.",
        "anchor": "#home-customize"
      },
      {
        "id": "home-install",
        "title": "Installare o aggiornare l’app",
        "access": "member",
        "purpose": "Usare la PWA sul dispositivo.",
        "path": "Altre azioni",
        "steps": [
          "Usa «Installa app» se disponibile.",
          "Se il browser non offre l’installazione diretta, segui le istruzioni proposte.",
          "Salva le modifiche in corso prima di «Aggiorna app»."
        ],
        "after": "Installazione e aggiornamento dipendono dal dispositivo; non devi registrarti nuovamente.",
        "note": "Venezia TPL si apre esternamente. La sua anteprima non è live.",
        "anchor": "#btn-install"
      },
      {
        "id": "home-logout",
        "title": "Uscire dall’account",
        "access": "member",
        "purpose": "Chiudere la sessione.",
        "path": "Altre azioni → Esci",
        "steps": [
          "Salva o annulla le operazioni in corso.",
          "Apri «Altre azioni».",
          "Usa «Esci»."
        ],
        "after": "Torni alla schermata di accesso.",
        "note": "Home non chiude la sessione.",
        "anchor": "#btn-logout"
      },
      {
        "id": "home-legal",
        "title": "Consultare privacy, avvertenze e crediti",
        "access": "guest",
        "purpose": "Leggere le informazioni sul progetto indipendente e le fonti.",
        "path": "Schermata di accesso / piè di pagina → Informativa privacy, avvertenze e crediti",
        "steps": [
          "Apri il collegamento all’informativa.",
          "Consulta l’indice di «Privacy e informazioni».",
          "Usa il comando di ritorno per rientrare nell’app."
        ],
        "after": "La consultazione non modifica le scelte privacy.",
        "note": "Le scelte che regolano le funzioni sono in «Privacy e consensi» dopo il login.",
        "anchor": "a[href=\"/legal.html\"]"
      }
    ]
  },
  {
    "id": "profilo",
    "title": "Area personale",
    "view": "home",
    "entries": [
      {
        "id": "profilo-account",
        "title": "Consultare il profilo e il calendario",
        "access": "member",
        "purpose": "Vedere i dati associati al tuo account.",
        "path": "Barra → Area personale",
        "steps": [
          "Apri «Area personale».",
          "Leggi «Profilo».",
          "Usa «Apri il mio calendario turni»."
        ],
        "after": "Le informazioni sono riferite al tuo account.",
        "note": "Comandante, Marinaio e Ispettore sono qualifiche; Amministratore è un accesso distinto.",
        "anchor": "#btn-profile"
      },
      {
        "id": "profilo-security",
        "title": "Modificare email o password",
        "access": "member",
        "purpose": "Aggiornare i dati di accesso con verifica.",
        "path": "Area personale",
        "steps": [
          "Compila «Nuovo indirizzo email personale» e/o «Nuova Password».",
          "Usa «Invia codice via email».",
          "Inserisci «Codice di sicurezza» e completa il salvataggio del profilo. Se non ricevi l’email, apri «Non ricevi il codice?» e comunica il riferimento a un amministratore che conosci."
        ],
        "after": "La modifica è registrata dopo la verifica richiesta.",
        "note": "Non condividere codice o password.",
        "anchor": "#btn-req-otp-prof"
      },
      {
        "id": "profilo-preferences",
        "title": "Gestire colori, tema e promemoria",
        "access": "member",
        "purpose": "Correggere le preferenze personali.",
        "path": "Area personale → Preferenze",
        "steps": [
          "Apri «Colori dei turni memorizzati».",
          "Usa «Modifica», «Ripristina» o «Ripristina preferenze colori».",
          "Usa «Ripristina promemoria» se desideri rivedere gli avvisi. Cambia tema dalla barra."
        ],
        "after": "Il ripristino non cambia i turni esistenti o i consensi.",
        "note": "Personalizza home modifica l’ordine delle schede, non i dati.",
        "anchor": "#profile-reset-colors"
      },
      {
        "id": "profilo-privacy",
        "title": "Consultare e gestire le scelte privacy",
        "access": "member",
        "purpose": "Capire quali dati vengono condivisi.",
        "path": "Altre azioni → Privacy e consensi",
        "steps": [
          "Apri «Privacy e consensi».",
          "Leggi l’informativa pertinente.",
          "Modifica o revoca le scelte solo dopo averne letto le conseguenze."
        ],
        "after": "Le scelte regolano l’accesso; la revoca può rimuovere i dati previsti dall’informativa.",
        "note": "Calendario, Prospetto, reperibilità e visualizzazione equipaggio sono distinti.",
        "anchor": "[aria-label=\"Privacy e consensi\"]"
      }
    ]
  },
  {
    "id": "calendario",
    "title": "Calendario turni",
    "view": "turni",
    "entries": [
      {
        "id": "calendario-add",
        "title": "Inserire un turno",
        "access": "member",
        "purpose": "Registrare il tuo turno personale e le ore retribuite.",
        "path": "Home → Calendario turni → Calendario",
        "steps": [
          "Scegli la data o usa «Inserisci turno».",
          "Seleziona «Giornata». Se l’orario non è ancora assegnato, scegli Lavoro e «DA ASS · Da assegnare»: non servono orari.",
          "Per gli altri turni lavorativi, indica codice facoltativo, inizio e fine; controlla ore retribuite e indennità.",
          "Scegli colore e nota privata se utili; usa «Salva turno».",
          "In «Controlla il turno» verifica e usa «Conferma»."
        ],
        "after": "Il turno appare nel calendario e nei riepiloghi. DA ASS è contato a parte, senza ore né indennità. Oltre mezzanotte il turno resta nel giorno in cui inizia.",
        "note": "Se manca il codice puoi inserire un turno libero; non inventare orari.",
        "anchor": "#shift-add",
        "tour": [
          [
            "#shift-tab-calendar",
            "Questa è la vista Calendario."
          ],
          [
            "#shift-add",
            "Da qui inizi a inserire un turno. La guida non salva nulla."
          ]
        ]
      },
      {
        "id": "calendario-rest",
        "title": "Registrare un riposo o un’assenza",
        "access": "member",
        "purpose": "Distinguere lavoro, R e RC.",
        "path": "Calendario turni → Inserisci turno",
        "steps": [
          "Scegli «Data» e «Giornata».",
          "Seleziona Riposo (R), Riposo compensativo (RC) o la causale effettiva disponibile.",
          "Usa «Salva turno», controlla e scegli «Conferma»."
        ],
        "after": "La giornata entra nei conteggi appropriati.",
        "note": "Ferie e altre assenze non sono riposi proponibili in Cambio turno.",
        "anchor": "#shift-kind"
      },
      {
        "id": "calendario-edit",
        "title": "Modificare o eliminare un turno",
        "access": "member",
        "purpose": "Correggere una giornata o una serie.",
        "path": "Calendario turni → turno → anteprima",
        "steps": [
          "Apri il turno interessato.",
          "Usa «Modifica» o «Elimina» (comandi accessibili Modifica turno / Elimina turno).",
          "Quando arriva l’orario di DA ASS, usa Modifica, scegli il turno effettivo, verifica orari e indennità e conferma soltanto la giornata interessata.",
          "Se è una serie leggi l’ambito della modifica o eliminazione.",
          "Verifica la conferma prima di proseguire."
        ],
        "after": "Il calendario e il riepilogo cambiano dopo la conferma.",
        "note": "Non eliminare una serie se vuoi correggere una sola giornata.",
        "anchor": "#shift-preview-edit"
      },
      {
        "id": "calendario-repeat",
        "title": "Ripetere un turno e gestire il colore",
        "access": "member",
        "purpose": "Registrare più occorrenze e riconoscere i codici.",
        "path": "Calendario turni → Salva turno → Controlla il turno",
        "steps": [
          "Imposta «Ripeti ogni» con il numero di giorni.",
          "Indica «fino al» o «Senza scadenza».",
          "Controlla l’anteprima e l’eventuale scelta degli orari da prospetto, poi conferma."
        ],
        "after": "Il colore del codice o della causale viene ricordato; la serie segue le impostazioni.",
        "note": "Il solo aggiornamento del prospetto non riscrive i turni già salvati.",
        "anchor": "#shift-interval"
      },
      {
        "id": "calendario-summary",
        "title": "Consultare ore, indennità e riepiloghi",
        "access": "member",
        "purpose": "Controllare i totali personali.",
        "path": "Calendario turni → Riepilogo ore",
        "steps": [
          "Apri «Riepilogo ore».",
          "Scegli il periodo con i controlli disponibili.",
          "Apri un totale per il dettaglio per giornata o mese."
        ],
        "after": "I totali derivano dal calendario, non costituiscono un cedolino ufficiale.",
        "note": "Verifica il turno di origine se un totale non torna.",
        "anchor": "#shift-tab-summary"
      },
      {
        "id": "calendario-detail",
        "title": "Leggere il dettaglio operativo del turno",
        "access": "member",
        "purpose": "Distinguere turno personale, turno macchina e corsa.",
        "path": "Calendario turni → turno → anteprima",
        "steps": [
          "Apri il codice del tuo turno.",
          "Leggi orario, ore retribuite e prospetto associato.",
          "Espandi le corse disponibili e consulta barca e codici personale."
        ],
        "after": "Il turno personale riguarda la giornata del lavoratore; il turno macchina il servizio del mezzo; la corsa il singolo viaggio programmato.",
        "note": "Un turno senza corse associate non è necessariamente errato.",
        "anchor": "#shift-preview-title"
      },
      {
        "id": "calendario-crew",
        "title": "Consultare l’equipaggio da calendario",
        "access": "crew",
        "purpose": "Vedere i nominativi disponibili per una corsa o avvicendamento.",
        "path": "Calendario turni / Orari → dettaglio → codice personale",
        "steps": [
          "Tocca il codice personale.",
          "Leggi «Equipaggio da calendario» e le voci «Monta» e «Smonta» quando presenti.",
          "Per condividere il tuo nominativo apri la relativa informativa e scegli se autorizzarlo."
        ],
        "after": "Sono mostrati nominativi ricostruiti dai calendari autorizzati, non una certificazione del ruolo svolto a bordo.",
        "note": "Dato assente non significa persona assente. La revoca del nominativo non cancella il calendario.",
        "anchor": "#crew-title"
      },
      {
        "id": "calendario-report",
        "title": "Segnalare un turno mancante",
        "access": "member",
        "purpose": "Inviare un contributo se il prospetto non contiene il turno.",
        "path": "Calendario turni → dettaglio",
        "steps": [
          "Se disponibile usa «Segnala turno mancante».",
          "Compila linea, codice, orari effettivi e ore retribuite. I pulsanti con orologio aprono la scelta di ore e minuti. Le date di validità sono facoltative.",
          "Usa «Invia segnalazione»."
        ],
        "after": "L’amministratore può esaminare la segnalazione; non viene pubblicata automaticamente.",
        "note": "Puoi inserire manualmente un turno quando il catalogo non è disponibile.",
        "anchor": "#shift-report-missing",
        "permission": "catalog.contribute"
      }
    ]
  },
  {
    "id": "cambi",
    "title": "Cambio turno",
    "view": "cambi",
    "entries": [
      {
        "id": "cambi-start",
        "title": "Scegliere come iniziare un cambio",
        "access": "swap",
        "purpose": "Usare il percorso corretto.",
        "path": "Home → Cambio turno → Nuovo cambio",
        "steps": [
          "Usa «Offri un turno» per pubblicare in Bacheca.",
          "Usa «Cerca nel prospetto» per consultare le giornate condivise.",
          "Usa «Proponi a un collega» per una trattativa privata."
        ],
        "after": "I tre ingressi hanno visibilità diversa; nessuno conferma da solo un cambio aziendale. DA ASS è scambiabile come lavoro senza vincoli orari: chi lo riceve trova Orario da assegnare nel proprio calendario e lo modifica quando riceve l’assegnazione. Se il turno cambia prima della conferma, ritira la pratica e concordane una nuova.",
        "note": "Per Comandante e Marinaio, secondo consensi e dati disponibili.",
        "anchor": "#swap-new",
        "tour": [
          [
            "#swap-tab-board",
            "Qui trovi la Bacheca."
          ],
          [
            "#swap-tab-roster",
            "Qui consulti il Prospetto."
          ],
          [
            "#swap-new",
            "Da qui scegli come iniziare un cambio."
          ]
        ]
      },
      {
        "id": "cambi-offer",
        "title": "Offrire un turno in Bacheca",
        "access": "swap",
        "purpose": "Rendere visibile una richiesta alla stessa mansione.",
        "path": "Cambio turno → Nuovo cambio → Offri un turno",
        "steps": [
          "Scegli il turno che cedi dal calendario o indica i dati ammessi.",
          "Indica data e tipo di turno che cerchi; aggiungi eventuali preferenze di orario, codice o linea.",
          "Usa «Verifica offerta» e controlla i dati.",
          "Conferma la pubblicazione."
        ],
        "after": "I colleghi abilitati possono rispondere alla stessa offerta. I calendari non cambiano.",
        "note": "In «Altre azioni» puoi salvare una bozza privata o trovare colleghi compatibili.",
        "anchor": "#swap-submit"
      },
      {
        "id": "cambi-roster",
        "title": "Cercare un collega nel Prospetto",
        "access": "swap",
        "purpose": "Trovare un turno nelle giornate condivise.",
        "path": "Cambio turno → Prospetto / Cerca nel prospetto",
        "steps": [
          "Seleziona periodo o data.",
          "Usa «Filtri del prospetto»; scorri la tabella anche in orizzontale.",
          "Apri la giornata del collega e usa «Proponi cambio» dove disponibile.",
          "Controlla la proposta."
        ],
        "after": "Inizi una trattativa con quel collega, non una pubblicazione generica.",
        "note": "Nessun risultato non dimostra che nessuno sia disponibile: il Prospetto contiene solo dati condivisi.",
        "anchor": "#swap-tab-roster"
      },
      {
        "id": "cambi-direct",
        "title": "Proporre un cambio a un collega",
        "access": "swap",
        "purpose": "Aprire una trattativa privata.",
        "path": "Cambio turno → Nuovo cambio → Proponi a un collega",
        "steps": [
          "Cerca un collega abilitato della tua mansione.",
          "Scegli «Stessa giornata» oppure «Due giornate» e le date richieste.",
          "Usa «Aggiungi un altro turno» se necessario.",
          "Usa «Verifica proposta», controlla Cedi e Ricevi, poi «Invia proposta»."
        ],
        "after": "Il collega riceve una proposta in ALI Utility; non viene inviata l’email aziendale.",
        "note": "Se non compare può non avere attivato reperibilità o condivisione.",
        "anchor": "#swap-bundle-panel"
      },
      {
        "id": "cambi-stessa-giornata",
        "title": "Cambiare turno nella stessa giornata",
        "access": "swap",
        "purpose": "Invertire due turni nello stesso giorno.",
        "path": "Cambio turno → Nuovo cambio → Proponi a un collega / Prospetto / risposta in Bacheca",
        "steps": [
          "Scegli «Stessa giornata».",
          "Seleziona «Data del cambio».",
          "Leggi «Turno che cedo» e «Turno che ricevo». Se il turno non è condiviso, sarà il collega a indicarlo.",
          "Usa «Verifica proposta» e «Invia proposta»."
        ],
        "after": "L’accordo non aggiorna i calendari: solo il mittente incaricato può confermare dopo l’invio dell’email.",
        "note": "Un solo giorno; nessun riposo dedotto da un calendario vuoto.",
        "anchor": "#swap-bundle-panel"
      },
      {
        "id": "cambi-spostare-riposo",
        "title": "Spostare un riposo con un cambio su due giornate",
        "access": "swap",
        "purpose": "Spostare R (riposo) o RC (riposo compensativo), mantenendo il proprio tipo di riposo.",
        "path": "Cambio turno → proposta → Due giornate (anche dal riposo nel Calendario)",
        "steps": [
          "Scegli «Due giornate».",
          "In «In che giorno lavorerai tu?» seleziona un tuo R o RC, ad esempio 09/12/2026 · R.",
          "In «In che giorno lavorerà il collega?» scegli un tuo giorno di lavoro, ad esempio 12/12/2026.",
          "Controlla «Il tuo riposo passa dal 09/12/2026 al 12/12/2026» e usa «Verifica proposta»."
        ],
        "after": "Se il collega lavora il 9 e ha RC il 12, dopo la conferma tu lavori il 9 e hai R il 12; lui ha RC il 9 e lavora il 12. Entrambi i calendari cambiano soltanto dopo la conferma finale dell’incaricato.",
        "note": "«Turno da indicare dal collega» significa non condiviso, non riposo verificato. Servono due date: non esistono debiti di riposo o aggiornamenti parziali.",
        "anchor": "#swap-bundle-panel"
      },
      {
        "id": "cambi-multi",
        "title": "Proporre un cambio su più date",
        "access": "swap",
        "purpose": "Concordare più giornate con lo stesso collega, anche R e RC.",
        "path": "Cambio turno → Prospetto o Proponi a un collega → proposta",
        "steps": [
          "Scegli «Stessa giornata» o «Due giornate» per il primo abbinamento.",
          "Compila le date e controlla i turni che cedi e ricevi.",
          "Usa «Aggiungi un altro turno» per aggiungere un altro abbinamento completo.",
          "Usa «Verifica proposta», leggi «Cedi» e «Ricevi» e le differenze, poi «Invia proposta»."
        ],
        "after": "Il collega può accettare o modificare l’intera proposta. L’accordo non aggiorna ancora i calendari.",
        "note": "Esempio: una coppia nella stessa data più una su date diverse con RC. Verifica ciascuna giornata nella conferma finale.",
        "anchor": "#swap-bundle-panel"
      },
      {
        "id": "cambi-respond",
        "title": "Rispondere a un’offerta o proposta",
        "access": "swap",
        "purpose": "Gestire richieste ricevute senza confondere Bacheca e trattativa.",
        "path": "Cambio turno → Bacheca / I miei cambi → Da gestire",
        "steps": [
          "Apri un’offerta in Bacheca e scegli «Proponi cambio».",
          "Se ricevi una proposta aprila in «Da gestire» e controlla le giornate.",
          "Usa «Controlla e accetta» e la conferma del pacchetto se corretto; altrimenti modifica o rifiuta con i comandi disponibili."
        ],
        "after": "La risposta alla Bacheca resta associata all’offerta. L’accordo non è un’autorizzazione aziendale.",
        "note": "Controlla tutte le giornate prima di accettare.",
        "anchor": "#swap-tab-mine"
      },
      {
        "id": "cambi-email",
        "title": "Preparare l’email e aggiornare i calendari",
        "access": "swap",
        "purpose": "Completare un cambio concordato.",
        "path": "Cambio turno → I miei cambi → In corso",
        "steps": [
          "Dopo l’accordo il mittente indicato nella pratica usa «Prepara email». Nelle nuove pratiche di Bacheca è normalmente chi ha pubblicato l’offerta; in Prospetto e proposta privata chi ha avviato la proposta. Per le pratiche precedenti vale il mittente già assegnato.",
          "Controlla destinatari, eventuale Cc autorizzata, oggetto e testo. Usa «Apri nell’app di posta», «Copia email completa» o «Copia solo il testo».",
          "Invia davvero attraverso il tuo servizio di posta: aprire o copiare la bozza non aggiorna i calendari.",
          "Solo dopo l’invio usa «Ho inviato l’email e confermo il cambio». Controlla tutte le date e conferma l’azione finale."
        ],
        "after": "La conferma finale aggiorna entrambi i calendari; non occorre una seconda conferma del collega. Non è prova di consegna, invio effettivo o autorizzazione aziendale.",
        "note": "Non confermare se non hai inviato l’email. In caso di esito incerto controlla I miei cambi prima di ripetere.",
        "anchor": "#swap-review-confirm"
      },
      {
        "id": "cambi-whatsapp",
        "title": "Copiare un’offerta per WhatsApp",
        "access": "swap",
        "purpose": "Condividere un riferimento a un’offerta pubblicata.",
        "path": "Cambio turno → I miei cambi → offerta aperta",
        "steps": [
          "Apri la tua offerta.",
          "Usa «Copia per WhatsApp».",
          "Incolla il testo nel messaggio che desideri inviare."
        ],
        "after": "Vengono copiati Offro, Cerco e link; non parte un messaggio automatico.",
        "note": "Non è una proposta privata, non invia email e non modifica il calendario.",
        "anchor": "#swap-tab-mine"
      },
      {
        "id": "cambi-status",
        "title": "Seguire lo stato e recuperare una bozza",
        "access": "swap",
        "purpose": "Ritrovare offerte e pratiche.",
        "path": "Cambio turno → I miei cambi",
        "steps": [
          "Consulta «Da gestire», «In corso» e «Conclusi».",
          "Apri la pratica per leggere le azioni disponibili.",
          "Se esiste una bozza usa «Riprendi bozza» o «Elimina bozza».",
          "Usa «Esporta i miei cambi» quando ti occorre l’esportazione."
        ],
        "after": "Gli stati distinguono azioni richieste e pratiche concluse; le bozze restano private.",
        "note": "Copiare un testo o aprire una notifica non conclude la pratica.",
        "anchor": "#swap-tab-mine"
      },
      {
        "id": "cambi-share",
        "title": "Gestire condivisione e reperibilità",
        "access": "swap",
        "purpose": "Scegliere come comparire ai colleghi della stessa mansione.",
        "path": "Cambio turno → Prospetto → Il mio calendario condiviso / Privacy e consensi",
        "steps": [
          "Apri «Il mio calendario condiviso».",
          "Leggi le informazioni e scegli «Attiva condivisione» o «Disattiva condivisione».",
          "Per la reperibilità usa «Privacy e consensi»."
        ],
        "after": "Condivisione, reperibilità e Bacheca sono distinte e condizionano le funzioni.",
        "note": "I dati privati del calendario non diventano automaticamente visibili a tutti.",
        "anchor": "#swap-roster-policy-open"
      }
    ]
  },
  {
    "id": "orari",
    "title": "Orari",
    "view": "orari",
    "entries": [
      {
        "id": "orari-departures",
        "title": "Trovare una partenza o un turno macchina",
        "access": "member",
        "purpose": "Consultare corse per fermata, linea o turno.",
        "path": "Home → Orari → Partenze",
        "steps": [
          "Apri «Partenze» e scegli la data di servizio.",
          "Usa «Cerca una fermata» oppure filtra «Linea», «Turno macchina» e «Turno personale».",
          "Apri una corsa nell’elenco."
        ],
        "after": "Gli orari sono programmati. Le ore oltre 24:00 appartengono al giorno successivo del servizio.",
        "note": "Se manca il GTFS della data, l’app lo indica. Un nuovo feed può essere disponibile prima dei turni: le associazioni non verificate restano assenti.",
        "anchor": "#schedule-tab-list",
        "tour": [
          [
            "#schedule-tab-list",
            "Qui trovi Partenze."
          ],
          [
            "#schedule-tab-map",
            "Qui trovi la Mappa."
          ],
          [
            "#schedule-tab-transit",
            "Qui trovi le valutazioni dei Transiti."
          ]
        ]
      },
      {
        "id": "orari-map",
        "title": "Leggere una corsa sulla Mappa",
        "access": "member",
        "purpose": "Seguire fermate, orari e posizione stimata.",
        "path": "Orari → Mappa / Partenze → corsa",
        "steps": [
          "Apri «Mappa» oppure seleziona una corsa.",
          "Scegli la data di servizio e tocca la corsa o il relativo elemento sulla mappa.",
          "Leggi fermate, barca e codici personale se disponibili; chiudi il dettaglio."
        ],
        "after": "La posizione è stimata dal programma orario, non GPS in tempo reale.",
        "note": "Non usare la stima per decisioni di sicurezza.",
        "anchor": "#schedule-tab-map"
      },
      {
        "id": "orari-transit",
        "title": "Controllare i transiti sotto i ponti",
        "access": "member",
        "purpose": "Individuare transiti da verificare.",
        "path": "Orari → Transiti",
        "steps": [
          "Apri «Transiti» e leggi luogo, orario ed esito.",
          "Distingui corsa e trasferimento «A vuoto».",
          "Se appare «Da verificare» leggi il motivo; usa «Verifica soglie per imbarcazione»."
        ],
        "after": "Le valutazioni dipendono da marea, soglie, assegnazioni e dati disponibili.",
        "note": "Non autorizzano il transito: verifica condizioni effettive e procedure.",
        "anchor": "#schedule-tab-transit"
      },
      {
        "id": "orari-crew",
        "title": "Leggere avvicendamenti e personale",
        "access": "crew",
        "purpose": "Individuare l’equipaggio disponibile per la corsa.",
        "path": "Orari → Partenze o Mappa → corsa",
        "steps": [
          "Apri il dettaglio della corsa.",
          "Distingui turno macchina e codice personale.",
          "Tocca il codice per «Equipaggio da calendario»; leggi «Monta» e «Smonta»."
        ],
        "after": "Sono informazioni ricostruite dai calendari autorizzati e dagli orari, non un registro di presenza.",
        "note": "Dato mancante non equivale ad assenza a bordo.",
        "anchor": "#crew-title"
      },
      {
        "id": "orari-assignments",
        "title": "Consultare le assegnazioni delle barche",
        "access": "member",
        "purpose": "Vedere la barca associata a un turno macchina.",
        "path": "Orari → Assegnazioni",
        "steps": [
          "Apri «Assegnazioni».",
          "Scegli «Data di servizio».",
          "Individua il turno macchina e apri «Dettagli» (o il comando amministrativo).",
          "Controlla fasce e avvisi."
        ],
        "after": "Le fasce indicano assegnazioni registrate, non la posizione fisica della barca.",
        "note": "Le modifiche e lo storico sono disponibili solo secondo i permessi individuali o del ruolo.",
        "anchor": "#schedule-tab-assignments"
      },
      {
        "id": "orari-assign",
        "title": "Assegnare una barca o copiare da ieri",
        "access": "admin",
        "purpose": "Registrare le barche sui turni macchina.",
        "path": "Orari → Assegnazioni",
        "steps": [
          "Scegli «Data di servizio». Usa «Copia da ieri» per riprendere le assegnazioni precedenti, se previsto.",
          "Per un turno usa «Assegna» o «Modifica».",
          "Scegli «Assegna barca», decorrenza e «Imbarcazione».",
          "Usa «Verifica modifica», leggi l’anteprima e scegli «Salva»."
        ],
        "after": "Le corse associate usano le fasce registrate. Il calendario personale non cambia.",
        "note": "Controlla la data scelta prima di copiare.",
        "anchor": "#machine-copy-previous",
        "permission": "assignments.operations"
      },
      {
        "id": "orari-change",
        "title": "Cambiare barca durante un turno",
        "access": "admin",
        "purpose": "Registrare una nuova barca da una decorrenza precisa.",
        "path": "Orari → Assegnazioni → Data di servizio → Modifica",
        "steps": [
          "Apri il turno macchina con «Modifica».",
          "In «Operazione» scegli «Aggiungi cambio barca».",
          "In «Decorrenza» scegli «Da una partenza» oppure «Da un orario» quando previsto; indica riferimento e «Imbarcazione».",
          "Usa «Verifica modifica»; controlla le fasce, poi «Salva»."
        ],
        "after": "La nuova barca viene associata alle corse/fasce successive alla decorrenza; il periodo precedente resta distinto.",
        "note": "Per una rettifica usa «Correggi assegnazione», non un cambio fittizio.",
        "anchor": "#machine-editor-submit",
        "permission": "assignments.operations"
      },
      {
        "id": "orari-correct",
        "title": "Correggere o rimuovere una fascia",
        "access": "admin",
        "permission": "assignments.operations",
        "purpose": "Gestire rettifiche e turni senza corse.",
        "path": "Orari → Assegnazioni",
        "steps": [
          "Apri «Modifica» e scegli «Correggi assegnazione» o «Rimuovi assegnazione».",
          "Seleziona la fascia; usa «Verifica modifica» e la conferma disponibile.",
          "Se previsto usa «Aggiungi turno senza corse» e «Conferma turno operativo» solo per un servizio effettivo."
        ],
        "after": "Le rettifiche incidono sulle fasce.",
        "note": "Se appare un conflitto ricarica prima di riprovare.",
        "anchor": "#machine-editor-submit"
      },
      {
        "id": "orari-history",
        "title": "Consultare lo storico delle assegnazioni",
        "access": "admin",
        "purpose": "Consultare il registro delle modifiche.",
        "path": "Orari → Assegnazioni",
        "steps": [
          "Scegli la data di servizio.",
          "Apri «Storico modifiche».",
          "Cerca per turno, barca o operatore; carica altre modifiche se disponibili."
        ],
        "after": "Lo storico non modifica le fasce operative.",
        "note": "La consultazione ordinaria delle assegnazioni non richiede questo permesso.",
        "anchor": "#machine-changes-details",
        "permission": "assignments.audit"
      }
    ]
  },
  {
    "id": "flotta",
    "title": "Flotta",
    "view": "flotta",
    "entries": [
      {
        "id": "flotta-boat",
        "title": "Trovare e consultare una barca",
        "access": "member",
        "purpose": "Leggere i dati di riferimento dell’imbarcazione.",
        "path": "Home → Flotta → Scheda imbarcazione",
        "steps": [
          "Apri «Scheda imbarcazione».",
          "Cerca «Nome imbarcazione» e seleziona il risultato.",
          "Leggi la scheda e «Transiti sotto i ponti»."
        ],
        "after": "I dati sono riferimenti raccolti dal personale, non la documentazione certificata.",
        "note": "Usa i documenti di bordo e le procedure ufficiali per le decisioni operative.",
        "anchor": "#vessel-query"
      },
      {
        "id": "flotta-favorites",
        "title": "Salvare e ritrovare un’imbarcazione preferita",
        "access": "member",
        "purpose": "Raggiungere più rapidamente una scheda.",
        "path": "Flotta → Scheda imbarcazione / Altre azioni",
        "steps": [
          "Seleziona la barca.",
          "Usa «Aggiungi ai preferiti» o «Rimuovi dai preferiti».",
          "Apri «Imbarcazioni preferite» dal menu."
        ],
        "after": "La preferenza è associata all’account.",
        "note": "Se l’elenco è vuoto aggiungi prima una barca.",
        "anchor": "#btn-favorites"
      },
      {
        "id": "flotta-discussion",
        "title": "Consultare e scrivere nella Discussione",
        "access": "discussion",
        "purpose": "Leggere messaggi sulle imbarcazioni.",
        "path": "Flotta → Discussione",
        "steps": [
          "Apri «Discussione» e leggi le informazioni richieste.",
          "Usa «Cerca imbarcazione o testo» o seleziona la barca.",
          "Apri la conversazione; usa «Scrivi messaggio» se necessario.",
          "Controlla testo e visibilità; consulta «Mostra messaggi precedenti»."
        ],
        "after": "I messaggi sono condivisi secondo le regole della sezione, non sono comunicazioni ufficiali.",
        "note": "Accesso secondo qualifica o eccezione individuale, previo consenso. Il pubblico dei messaggi non viene ampliato.",
        "anchor": "#fleet-tab-reports",
        "permission": "discussion.access"
      }
    ]
  },
  {
    "id": "meteo",
    "title": "Meteo lagunare",
    "view": "visibilita",
    "entries": [
      {
        "id": "meteo-read",
        "title": "Leggere visibilità, vento e altri dati",
        "access": "member",
        "purpose": "Consultare le rilevazioni disponibili.",
        "path": "Home → Meteo lagunare",
        "steps": [
          "Seleziona «Visibilità», «Vento» o «Altri dati».",
          "Leggi stazione, valore, unità e ora di rilevazione.",
          "Controlla gli avvisi; apri «Fonti e aggiornamento»."
        ],
        "after": "I valori mostrano la fonte e l’ultimo dato disponibile.",
        "note": "Dato mancante o non aggiornato non significa condizioni favorevoli.",
        "anchor": "#meteo-tab-visibilita",
        "tour": [
          [
            "#meteo-tab-visibilita",
            "Qui trovi la visibilità."
          ],
          [
            "#meteo-tab-vento",
            "Qui trovi il vento."
          ],
          [
            "#meteo-tab-altri",
            "Qui trovi gli altri dati."
          ]
        ]
      },
      {
        "id": "meteo-history",
        "title": "Consultare lo storico di un sensore",
        "access": "member",
        "purpose": "Confrontare l’andamento delle rilevazioni.",
        "path": "Meteo lagunare → riga del sensore",
        "steps": [
          "Tocca la riga che apre «Storico».",
          "Scegli l’intervallo disponibile; leggi grafico, orari e statistiche.",
          "Controlla eventuali buchi, poi chiudi."
        ],
        "after": "Lo storico mostra dati acquisiti, non misure mancanti ricostruite con certezza.",
        "note": "Verifica le fonti ufficiali se la fonte non è raggiungibile.",
        "anchor": "#meteo-history-dialog"
      }
    ]
  },
  {
    "id": "marea",
    "title": "Marea",
    "view": "marea",
    "entries": [
      {
        "id": "marea-read",
        "title": "Leggere livello, previsione e MOSE",
        "access": "member",
        "purpose": "Consultare marea osservata, previsione e barriere.",
        "path": "Home → Marea",
        "steps": [
          "Leggi «Livello misurato» e l’orario.",
          "Controlla «Prossimi estremi» e previsioni.",
          "Apri le informazioni MOSE o «Fonti e aggiornamento»."
        ],
        "after": "Misure, previsioni e MOSE possono avere tempi di aggiornamento diversi.",
        "note": "Non confondere previsione e misura; verifica le condizioni reali.",
        "anchor": "#tide-observation-title"
      },
      {
        "id": "marea-chart",
        "title": "Ingrandire il grafico della marea",
        "access": "member",
        "purpose": "Confrontare l’andamento nel tempo.",
        "path": "Marea → Andamento della marea",
        "steps": [
          "Scegli «Intervallo» (24, 48 o 72 ore).",
          "Leggi grafico, misure e previsioni.",
          "Usa «Ingrandisci» e poi «Chiudi»."
        ],
        "after": "Cambia l’intervallo visualizzato, non la fonte.",
        "note": "Se mancano informazioni consulta il bollettino ufficiale.",
        "anchor": "#tide-interval"
      },
      {
        "id": "marea-threshold",
        "title": "Verificare le soglie per una barca",
        "access": "member",
        "purpose": "Consultare indicazioni di transito.",
        "path": "Marea → Transito imbarcazione",
        "steps": [
          "Apri «Transito imbarcazione» e scegli la barca.",
          "Controlla misura, soglia e previsioni disponibili.",
          "Usa «Apri Transiti in Orari e Utilità operativa» se devi verificare corse."
        ],
        "after": "L’esito è una stima operativa, non un’autorizzazione.",
        "note": "Se manca barca o soglia verifica manualmente.",
        "anchor": "#tide-transit-title"
      }
    ]
  },
  {
    "id": "ordinanze",
    "title": "Ordinanze",
    "view": "ordinanze",
    "entries": [
      {
        "id": "ordinanze-search",
        "title": "Cercare e filtrare un’ordinanza",
        "access": "member",
        "purpose": "Trovare atti acquisiti di navigazione e viabilità acquea.",
        "path": "Home → Orari → Ordinanze · BETA",
        "steps": [
          "Digita in «Cerca nei titoli e nel testo delle ordinanze».",
          "Scegli «Tutte», «Oggi», «Future», «Trascorse» o «Incerte».",
          "Usa «Filtri» per ente, zona e ordinamento; «Azzera filtri» per ripartire."
        ],
        "after": "Compaiono gli atti acquisiti compatibili; il testo può essere parzialmente indicizzato.",
        "note": "Virgola: almeno una parola; spazio: tutte. Nessun risultato non equivale a nessuna ordinanza.",
        "anchor": "#ordinances-query",
        "tour": [
          [
            "#ordinances-query",
            "Qui cerchi nei titoli e testi disponibili."
          ],
          [
            "#ordinances-filter-toggle",
            "Qui trovi i filtri."
          ]
        ]
      },
      {
        "id": "ordinanze-official",
        "title": "Aprire l’atto originale e verificare la validità",
        "access": "member",
        "purpose": "Verificare l’atto ufficiale e la copertura.",
        "path": "Ordinanze → risultato / Fonti e aggiornamento",
        "steps": [
          "Leggi ente, numero e date dichiarate.",
          "Usa il collegamento «Apri PDF ufficiale», «Apri elenco ufficiale» o «Apri scheda ufficiale» disponibile.",
          "Apri «Fonti e aggiornamento» per verificare la copertura."
        ],
        "after": "Le date dichiarate non certificano la vigenza; fanno fede gli atti ufficiali e le modifiche.",
        "note": "La fonte automatica può essere incompleta o non raggiungibile.",
        "anchor": "#ordinances-sources-dialog"
      }
    ]
  },
  {
    "id": "documenti",
    "title": "Documenti utili",
    "view": "documenti",
    "entries": [
      {
        "id": "documenti-search",
        "title": "Trovare un documento",
        "access": "member",
        "purpose": "Consultare la raccolta riservata di immagini e PDF.",
        "path": "Home → Documenti utili",
        "steps": [
          "Digita titolo o descrizione in «Cerca documento».",
          "Scegli «Tipo documento»: Tutti i documenti, PDF o Immagini.",
          "Tocca la miniatura o «Apri file»."
        ],
        "after": "Si apre la finestra interna dell’app.",
        "note": "Se manca una miniatura prova «Apri file» o il download.",
        "anchor": "#documents-search",
        "tour": [
          [
            "#documents-search",
            "Qui cerchi titolo o descrizione."
          ],
          [
            "#documents-filter-trigger",
            "Qui selezioni il tipo di documento."
          ]
        ]
      },
      {
        "id": "documenti-open",
        "title": "Aprire, ingrandire o scaricare un file",
        "access": "member",
        "purpose": "Leggere una foto o un PDF.",
        "path": "Documenti utili → Apri file",
        "steps": [
          "Apri file o miniatura.",
          "Usa «Ingrandisci»; per PDF multipagina usa «Pagina precedente» e «Pagina successiva».",
          "Usa «Scarica PDF» o «Scarica immagine».",
          "Chiudi con X, Esc o Indietro per tornare all’elenco."
        ],
        "after": "Ritorni al contesto di consultazione.",
        "note": "Se il PDF non è visualizzabile resta «Scarica PDF». Fanno fede le fonti ufficiali.",
        "anchor": "#document-preview"
      },
      {
        "id": "documenti-manage",
        "title": "Caricare, modificare o rimuovere un documento",
        "access": "admin",
        "purpose": "Amministrare la raccolta.",
        "path": "Documenti utili → Gestisci documenti",
        "steps": [
          "Compila titolo e descrizione; usa «Scegli file» per PDF, JPEG, PNG o WebP fino a 15 MB.",
          "Imposta «Visibile nella raccolta» e usa «Salva documento».",
          "Per file esistenti usa «Modifica», «Sposta su», «Sposta giù» o «Elimina».",
          "Usa «Consulta raccolta» per tornare alla lettura."
        ],
        "after": "Un nuovo documento visibile genera una notifica. Caricare un file nascosto non avvisa i colleghi. Anche rendere nuovamente visibile un file nascosto genera una nuova pubblicazione; rinomina, sostituzione di un file già visibile e riordino non la duplicano.",
        "note": "Limiti: 60 documenti, 150 MB complessivi. Non caricare dati personali non necessari. Per la scrittura resta necessaria la presa visione amministrativa.",
        "anchor": "#documents-manage",
        "permission": "documents.manage"
      }
    ]
  },
  {
    "id": "notifiche",
    "title": "Notifiche",
    "view": "home",
    "entries": [
      {
        "id": "notifiche-open",
        "title": "Aprire una notifica e raggiungere il contenuto",
        "access": "member",
        "purpose": "Trovare una novità o un’azione da gestire.",
        "path": "Barra superiore → Notifiche",
        "steps": [
          "Apri la campanella «Notifiche».",
          "Leggi la notifica; usa i filtri disponibili, incluso «Documenti».",
          "Tocca la riga per raggiungere la pratica, discussione, informativa, documento o funzione amministrativa disponibile."
        ],
        "after": "La lettura viene registrata sul tuo account; il collegamento apre il contenuto autorizzato.",
        "note": "Non equivale a confermare un cambio o approvare un account. Se il contenuto non è più disponibile, leggi il messaggio.",
        "anchor": "#btn-notifications"
      },
      {
        "id": "notifiche-read",
        "title": "Segnare le notifiche come lette",
        "access": "member",
        "purpose": "Tenere aggiornato il contatore.",
        "path": "Notifiche",
        "steps": [
          "Apri la campanella.",
          "Consulta le voci non lette o usa «Segna tutte come lette».",
          "Chiudi il pannello per continuare."
        ],
        "after": "Il contatore delle non lette si aggiorna. Le pratiche restano invariate.",
        "note": "Se l’aggiornamento fallisce usa «Riprova».",
        "anchor": "#notification-read-all"
      },
      {
        "id": "notifiche-documenti",
        "title": "Consultare i nuovi documenti pubblicati",
        "access": "member",
        "purpose": "Raggiungere direttamente il documento appena pubblicato.",
        "path": "Notifiche → Documenti → Apri documento",
        "steps": [
          "Apri «Notifiche» e scegli «Documenti».",
          "Tocca «Nuovo documento pubblicato» e leggi il titolo.",
          "Nella raccolta usa «Apri file» per consultarlo."
        ],
        "after": "Si apre la raccolta sul documento interessato; la notifica viene segnata come letta sul tuo account.",
        "note": "Un documento nascosto o rimosso non è consultabile. La pubblicazione non invia email o messaggi esterni.",
        "anchor": "[data-notification-filter=\"documents\"]"
      }
    ]
  },
  {
    "id": "admin",
    "title": "Gestione utenti",
    "view": "home",
    "entries": [
      {
        "id": "admin-approve",
        "title": "Approvare e aggiornare un account",
        "access": "admin",
        "purpose": "Gestire le registrazioni e i permessi.",
        "path": "Altre azioni → Gestione utenti",
        "steps": [
          "Apri «Da verificare», «Da approvare» o «Utenti». I tentativi incompleti restano visibili per sette giorni; usa «Gestisci» per correggere l’email, reinviare, verificare con il riferimento o eliminare.",
          "Cerca per nome, matricola o gruppo.",
          "Usa «Modifica» e verifica Qualifica, Accesso e Gruppo nella finestra.",
          "Usa «Approva accesso» per la registrazione e conferma."
        ],
        "after": "L’accesso e la qualifica vengono aggiornati solo dopo il salvataggio.",
        "note": "Qualifica operativa e accesso amministrativo sono distinti.",
        "anchor": "#btn-admin"
      },
      {
        "id": "admin-edit",
        "title": "Modificare un account",
        "access": "admin",
        "purpose": "Aggiornare qualifica operativa, accesso o gruppo senza spostare l’elenco.",
        "path": "Altre azioni → Gestione utenti → Utenti → Modifica",
        "steps": [
          "Cerca l’account e usa «Modifica».",
          "Scegli «Qualifica» (Comandante, Marinaio, Ispettore), «Accesso» e «Gruppo».",
          "Usa «Salva modifiche» quando disponibile e conferma.",
          "Per uscire senza salvare usa «Annulla» o «Chiudi» e conferma."
        ],
        "after": "Tornano visibili l’elenco, la ricerca e il tab originari; soltanto le modifiche confermate cambiano l’account.",
        "note": "Qualifica non equivale ad accesso amministrativo. Non puoi revocare il tuo stesso ruolo amministratore.",
        "anchor": "#admin-edit-modal"
      },
      {
        "id": "admin-permissions",
        "title": "Modificare i permessi individuali",
        "access": "admin",
        "purpose": "Consentire o negare una delle sei regole già previste per ruolo o qualifica.",
        "path": "Gestione utenti → Utenti → Permessi",
        "steps": [
          "Cerca l’utente e apri «Permessi», separato da «Modifica account».",
          "Leggi lo stato effettivo e la sua origine; tocca la riga del permesso da modificare.",
          "Scegli «Usa la regola del ruolo o della qualifica», «Consenti» oppure «Nega».",
          "Leggi l’anteprima automatica, anche quando un vincolo impedisce l’accesso. Usa «Salva modifica» oppure «Annulla».",
          "Consulta «Registro modifiche» per verificare autore e data."
        ],
        "after": "Dopo il salvataggio torni alla riga aggiornata. La modifica vale anche per le sessioni già aperte; usando la regola del ruolo o della qualifica si ripristina il valore ereditato.",
        "note": "Non modifica qualifica, consensi, pubblico dei messaggi o compatibilità dei Cambi. Gli scambi restano tra colleghi della stessa qualifica.",
        "anchor": "#permission-dialog"
      },
      {
        "id": "admin-deactivate",
        "title": "Disattivare o eliminare un account",
        "access": "admin",
        "purpose": "Gestire un account che non deve più accedere.",
        "path": "Gestione utenti → Utenti",
        "steps": [
          "Cerca l’account corretto e usa «Modifica».",
          "Usa «Disattiva account» o l’azione di eliminazione solo se appropriata.",
          "Leggi e conferma le conseguenze."
        ],
        "after": "La disattivazione interrompe l’accesso; l’eliminazione è distinta e soggetta ai vincoli dell’app.",
        "note": "Non procedere se l’identità o le conseguenze sono incerte.",
        "anchor": "#admin-tab-users"
      },
      {
        "id": "admin-reports",
        "title": "Gestire segnalazioni e backup",
        "access": "admin",
        "purpose": "Esaminare contributi al catalogo e accedere alle funzioni riservate.",
        "path": "Gestione utenti",
        "steps": [
          "Apri «Segnalazioni turni»; controlla i dati e usa «Approva e pubblica» o «Rifiuta». Come nel CSV, le date di validità vuote indicano un intervallo senza il relativo limite; non sono ammessi periodi sovrapposti.",
          "Consulta «CSV contributi approvati» se necessario.",
          "Usa «Scarica backup cifrato» solo per la gestione autorizzata.",
          "In «Strumenti di servizio → Verifica assistita», controlla il riferimento e l’identità del collega tramite un recapito già conosciuto prima di generare un codice. Non chiedere mai la password; consulta le ultime verifiche se necessario.",
          "Per il cambio di stagione consulta la scheda «Aggiornare o importare il GTFS»."
        ],
        "after": "L’approvazione pubblica il contributo; il backup è cifrato. Gli aggiornamenti stagionali validati sono letti senza deploy di codice.",
        "note": "Non divulgare informazioni di account o archivi. «Gestisci documenti» apre la raccolta amministrativa.",
        "anchor": "#admin-catalog-reports"
      },
      {
        "id": "admin-gtfs",
        "title": "Aggiornare o importare il GTFS",
        "access": "admin",
        "purpose": "Recuperare gli orari ufficiali anche se GitHub Actions non si avvia.",
        "path": "Gestione utenti → Strumenti di servizio → Aggiornamento GTFS",
        "steps": [
          "Apri «Aggiornamento GTFS» e leggi lo stato dell’archivio. Usa «Verifica aggiornamenti» per controllare la fonte ufficiale.",
          "Se hai lo ZIP ufficiale Alilaguna, usa «Seleziona ZIP» (massimo 5 MB), poi «Verifica file».",
          "Controlla versione, date, corse, fermate, esito CSV e conflitti. La verifica non modifica i dati in uso.",
          "Se il risultato lo consente, usa «Importa GTFS» e conferma la provenienza ufficiale entro dieci minuti. «Annulla» scarta la verifica.",
          "Controlla l’esito e gli avvisi. Per nuove associazioni aggiorna i CSV su GitHub e leggi il rapporto di Aggiorna GTFS Alilaguna."
        ],
        "after": "I dati pubblicati sono acquisiti senza deploy di codice; i periodi validi determinano gli orari consultati.",
        "note": "In caso di errore o conflitto non forzare le date. Se il file o l’archivio cambiano, ripeti la verifica. La conferma è riservata all’amministratore che ha verificato il file.",
        "anchor": "#admin-seasonal-tools"
      }
    ]
  }
];
export const guideEntryCount=guideGroups.reduce((n,g)=>n+g.entries.length,0);
