// Identificatori stabili. Un adattatore non verificato non è esposto dall'editor e non cambia l'accesso esistente.
export const CAPABILITY_CATALOG_VERSION=1;
export const CAPABILITIES=Object.freeze([
  {
    "id": "fleet.list",
    "area": "Flotta",
    "label": "Consultare elenco e schede",
    "scope": "boat",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "fleet",
    "requires": [],
    "integrated": true
  },
  {
    "id": "fleet.detail",
    "area": "Flotta",
    "label": "Aprire scheda imbarcazione",
    "scope": "boat",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "fleet",
    "requires": [
      "fleet.list"
    ],
    "integrated": true
  },
  {
    "id": "discussion.read",
    "area": "Discussioni",
    "label": "Leggere messaggi correnti",
    "scope": "boat",
    "baseline": "discussion",
    "privacy": "discussion",
    "adapter": "discussion",
    "requires": [
      "discussion.watermark"
    ],
    "integrated": true
  },
  {
    "id": "discussion.history",
    "area": "Discussioni",
    "label": "Consultare lo storico dei messaggi",
    "scope": "boat",
    "baseline": "discussion",
    "privacy": "discussion",
    "adapter": "discussion",
    "requires": [
      "discussion.read"
    ],
    "integrated": true
  },
  {
    "id": "discussion.publish",
    "area": "Discussioni",
    "label": "Pubblicare un messaggio",
    "scope": "boat",
    "baseline": "discussion",
    "privacy": "discussion",
    "adapter": "discussion",
    "requires": [
      "discussion.read"
    ],
    "integrated": true
  },
  {
    "id": "discussion.reply",
    "area": "Discussioni",
    "label": "Rispondere a un messaggio",
    "scope": "boat",
    "baseline": "discussion",
    "privacy": "discussion",
    "adapter": "discussion",
    "requires": [
      "discussion.read"
    ],
    "integrated": true
  },
  {
    "id": "discussion.moderate",
    "area": "Discussioni",
    "label": "Rimuovere un messaggio",
    "scope": "boat",
    "baseline": "discussionAdmin",
    "privacy": "discussion",
    "adapter": "discussion",
    "requires": [
      "discussion.read"
    ],
    "integrated": true
  },
  {
    "id": "discussion.mark_read",
    "area": "Discussioni",
    "label": "Registrare la lettura",
    "scope": "boat",
    "baseline": "discussion",
    "privacy": "discussion",
    "adapter": "discussion",
    "requires": [
      "discussion.read"
    ],
    "integrated": true
  },
  {
    "id": "discussion.watermark",
    "area": "Discussioni",
    "label": "Ottenere la propria filigrana",
    "scope": "own",
    "baseline": "discussion",
    "privacy": "discussion",
    "adapter": "discussion",
    "requires": [],
    "integrated": true
  },
  {
    "id": "discussion.verify_watermark",
    "area": "Discussioni",
    "label": "Verificare la filigrana",
    "scope": "global",
    "baseline": "discussionAdmin",
    "privacy": "discussion",
    "adapter": "discussion",
    "requires": [],
    "integrated": true
  },
  {
    "id": "schedule.departures",
    "area": "Orari",
    "label": "Consultare Partenze",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "schedule",
    "requires": [],
    "integrated": false
  },
  {
    "id": "schedule.map",
    "area": "Orari",
    "label": "Consultare Mappa",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "schedule",
    "requires": [],
    "integrated": false
  },
  {
    "id": "schedule.trip_detail",
    "area": "Orari",
    "label": "Consultare dettaglio corsa e avvicendamenti",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "schedule",
    "requires": [],
    "integrated": false
  },
  {
    "id": "schedule.transits",
    "area": "Orari",
    "label": "Consultare Transiti e avvisi",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "schedule",
    "requires": [],
    "integrated": false
  },
  {
    "id": "crew.names",
    "area": "Orari",
    "label": "Consultare equipaggio nominativo",
    "scope": "shared",
    "baseline": "all",
    "privacy": null,
    "adapter": "crew",
    "requires": [],
    "integrated": false
  },
  {
    "id": "assignments.read",
    "area": "Assegnazioni",
    "label": "Consultare fasce",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "assignments",
    "requires": [],
    "integrated": true
  },
  {
    "id": "assignments.assign",
    "area": "Assegnazioni",
    "label": "Assegnare inizialmente una barca",
    "scope": "global",
    "baseline": "admin",
    "privacy": "operational",
    "adapter": "assignments",
    "requires": [
      "assignments.read"
    ],
    "integrated": true
  },
  {
    "id": "assignments.change",
    "area": "Assegnazioni",
    "label": "Cambiare barca nel turno",
    "scope": "global",
    "baseline": "admin",
    "privacy": "operational",
    "adapter": "assignments",
    "requires": [
      "assignments.read"
    ],
    "integrated": true
  },
  {
    "id": "assignments.correct",
    "area": "Assegnazioni",
    "label": "Correggere una fascia",
    "scope": "global",
    "baseline": "admin",
    "privacy": "operational",
    "adapter": "assignments",
    "requires": [
      "assignments.read"
    ],
    "integrated": true
  },
  {
    "id": "assignments.remove",
    "area": "Assegnazioni",
    "label": "Rimuovere una fascia",
    "scope": "global",
    "baseline": "admin",
    "privacy": "operational",
    "adapter": "assignments",
    "requires": [
      "assignments.read"
    ],
    "integrated": true
  },
  {
    "id": "assignments.copy",
    "area": "Assegnazioni",
    "label": "Copia da ieri",
    "scope": "global",
    "baseline": "admin",
    "privacy": "operational",
    "adapter": "assignments",
    "requires": [
      "assignments.read"
    ],
    "integrated": true
  },
  {
    "id": "assignments.confirm",
    "area": "Assegnazioni",
    "label": "Confermare turno operativo",
    "scope": "global",
    "baseline": "admin",
    "privacy": "operational",
    "adapter": "assignments",
    "requires": [
      "assignments.read"
    ],
    "integrated": true
  },
  {
    "id": "assignments.history",
    "area": "Assegnazioni",
    "label": "Consultare lo storico nominativo",
    "scope": "global",
    "baseline": "admin",
    "privacy": "operational",
    "adapter": "assignments",
    "requires": [
      "assignments.read"
    ],
    "integrated": true
  },
  {
    "id": "weather.read",
    "area": "Meteo lagunare",
    "label": "Consultare valori correnti e fonti",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "weather",
    "requires": [],
    "integrated": true
  },
  {
    "id": "weather.history",
    "area": "Meteo lagunare",
    "label": "Consultare storico e grafici",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "weather",
    "requires": [],
    "integrated": true
  },
  {
    "id": "tide.read",
    "area": "Marea",
    "label": "Consultare livello e previsioni",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "tide",
    "requires": [],
    "integrated": true
  },
  {
    "id": "tide.history",
    "area": "Marea",
    "label": "Consultare storico e grafici",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "tide",
    "requires": [],
    "integrated": true
  },
  {
    "id": "mose.read",
    "area": "Marea",
    "label": "Consultare MOSE",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "mose",
    "requires": [],
    "integrated": true
  },
  {
    "id": "ordinances.open",
    "area": "Ordinanze",
    "label": "Aprire la sezione",
    "scope": "global",
    "baseline": "all",
    "privacy": null,
    "adapter": "ordinances",
    "requires": [],
    "integrated": true
  },
  {
    "id": "ordinances.read",
    "area": "Ordinanze",
    "label": "Consultare gli atti acquisiti",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "ordinances",
    "requires": [],
    "integrated": true
  },
  {
    "id": "ordinances.history",
    "area": "Ordinanze",
    "label": "Ricercare nell'archivio",
    "scope": "global",
    "baseline": "all",
    "privacy": "operational",
    "adapter": "ordinances",
    "requires": [],
    "integrated": false
  },
  {
    "id": "calendar.read",
    "area": "Calendario turni",
    "label": "Consultare il proprio calendario",
    "scope": "own",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [],
    "integrated": true
  },
  {
    "id": "calendar.detail",
    "area": "Calendario turni",
    "label": "Consultare dettaglio turno",
    "scope": "own",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [
      "calendar.read"
    ],
    "integrated": true
  },
  {
    "id": "calendar.history",
    "area": "Calendario turni",
    "label": "Consultare giornate conservate",
    "scope": "own",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [],
    "integrated": true
  },
  {
    "id": "calendar.summary",
    "area": "Calendario turni",
    "label": "Consultare riepiloghi e indennità",
    "scope": "own",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [],
    "integrated": true
  },
  {
    "id": "calendar.insert",
    "area": "Calendario turni",
    "label": "Inserire turno o riposo",
    "scope": "own",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [
      "calendar.read"
    ],
    "integrated": true
  },
  {
    "id": "calendar.edit",
    "area": "Calendario turni",
    "label": "Modificare turno o riposo",
    "scope": "own",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [
      "calendar.read",
      "calendar.detail"
    ],
    "integrated": true
  },
  {
    "id": "calendar.series",
    "area": "Calendario turni",
    "label": "Gestire serie di turni",
    "scope": "own",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [
      "calendar.read"
    ],
    "integrated": true
  },
  {
    "id": "calendar.delete",
    "area": "Calendario turni",
    "label": "Eliminare turno o serie",
    "scope": "own",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [
      "calendar.read"
    ],
    "integrated": true
  },
  {
    "id": "catalog.read",
    "area": "Calendario turni",
    "label": "Consultare catalogo e causali",
    "scope": "global",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [],
    "integrated": true
  },
  {
    "id": "catalog.report",
    "area": "Calendario turni",
    "label": "Segnalare turno mancante",
    "scope": "own",
    "baseline": "swap",
    "privacy": "calendar",
    "adapter": "calendar",
    "requires": [],
    "integrated": true
  },
  {
    "id": "swaps.board",
    "area": "Cambio turno",
    "label": "Consultare Bacheca della propria qualifica",
    "scope": "qualification",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.board_extended",
    "area": "Cambio turno",
    "label": "Consultare offerte di altre qualifiche autorizzate",
    "scope": "shared",
    "baseline": "none",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.roster",
    "area": "Cambio turno",
    "label": "Consultare Prospetto condiviso",
    "scope": "qualification",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.practices",
    "area": "Cambio turno",
    "label": "Consultare le proprie pratiche",
    "scope": "participant",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.history",
    "area": "Cambio turno",
    "label": "Consultare storico delle proprie pratiche",
    "scope": "participant",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.publish",
    "area": "Cambio turno",
    "label": "Pubblicare un'offerta",
    "scope": "own",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.edit_offer",
    "area": "Cambio turno",
    "label": "Modificare offerta",
    "scope": "own",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": true
  },
  {
    "id": "swaps.direct",
    "area": "Cambio turno",
    "label": "Proporre cambio privato",
    "scope": "participant",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.reply",
    "area": "Cambio turno",
    "label": "Rispondere a un'offerta",
    "scope": "participant",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.counter",
    "area": "Cambio turno",
    "label": "Inviare controproposta",
    "scope": "participant",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.accept",
    "area": "Cambio turno",
    "label": "Accettare o rifiutare proposta",
    "scope": "participant",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.cancel",
    "area": "Cambio turno",
    "label": "Annullare o ritirare pratica",
    "scope": "participant",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.draft",
    "area": "Cambio turno",
    "label": "Gestire bozza",
    "scope": "own",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.mail",
    "area": "Cambio turno",
    "label": "Preparare bozza email",
    "scope": "participant",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.cc",
    "area": "Cambio turno",
    "label": "Autorizzare copia conoscenza",
    "scope": "own",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.apply",
    "area": "Cambio turno",
    "label": "Confermare aggiornamento dei calendari",
    "scope": "participant",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.activity",
    "area": "Cambio turno",
    "label": "Consultare attività delle proprie pratiche",
    "scope": "own",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "swaps.mark_read",
    "area": "Cambio turno",
    "label": "Registrare lettura attività",
    "scope": "own",
    "baseline": "swap",
    "privacy": "swap",
    "adapter": "swaps",
    "requires": [],
    "integrated": false
  },
  {
    "id": "documents.read",
    "area": "Documenti utili",
    "label": "Consultare raccolta pubblicata",
    "scope": "document",
    "baseline": "all",
    "privacy": null,
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.preview",
    "area": "Documenti utili",
    "label": "Aprire anteprima",
    "scope": "document",
    "baseline": "all",
    "privacy": null,
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.download",
    "area": "Documenti utili",
    "label": "Scaricare documento",
    "scope": "document",
    "baseline": "all",
    "privacy": null,
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.hidden",
    "area": "Documenti utili",
    "label": "Consultare documenti nascosti",
    "scope": "document",
    "baseline": "admin",
    "privacy": null,
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.upload",
    "area": "Documenti utili",
    "label": "Caricare documento",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.edit",
    "area": "Documenti utili",
    "label": "Modificare metadati",
    "scope": "document",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.replace",
    "area": "Documenti utili",
    "label": "Sostituire file",
    "scope": "document",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.publish",
    "area": "Documenti utili",
    "label": "Pubblicare documento",
    "scope": "document",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.hide",
    "area": "Documenti utili",
    "label": "Occultare documento",
    "scope": "document",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.reorder",
    "area": "Documenti utili",
    "label": "Riordinare raccolta",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "documents.delete",
    "area": "Documenti utili",
    "label": "Rimuovere documento",
    "scope": "document",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "documents",
    "requires": [],
    "integrated": true
  },
  {
    "id": "notifications.read",
    "area": "Notifiche",
    "label": "Consultare notifiche",
    "scope": "own",
    "baseline": "all",
    "privacy": null,
    "adapter": "notifications",
    "requires": [],
    "integrated": false
  },
  {
    "id": "notifications.mark_read",
    "area": "Notifiche",
    "label": "Segnare notifiche come lette",
    "scope": "own",
    "baseline": "all",
    "privacy": null,
    "adapter": "notifications",
    "requires": [],
    "integrated": false
  },
  {
    "id": "notifications.open",
    "area": "Notifiche",
    "label": "Aprire contenuto notificato",
    "scope": "own",
    "baseline": "all",
    "privacy": null,
    "adapter": "notifications",
    "requires": [],
    "integrated": false
  },
  {
    "id": "favorites.read",
    "area": "Preferiti",
    "label": "Consultare preferiti",
    "scope": "own",
    "baseline": "all",
    "privacy": null,
    "adapter": "favorites",
    "requires": [],
    "integrated": true
  },
  {
    "id": "favorites.write",
    "area": "Preferiti",
    "label": "Aggiungere e rimuovere preferiti",
    "scope": "own",
    "baseline": "all",
    "privacy": null,
    "adapter": "favorites",
    "requires": [
      "favorites.read"
    ],
    "integrated": true
  },
  {
    "id": "preferences.read",
    "area": "Preferenze",
    "label": "Consultare preferenze",
    "scope": "own",
    "baseline": "all",
    "privacy": null,
    "adapter": "preferences",
    "requires": [],
    "integrated": false
  },
  {
    "id": "preferences.home",
    "area": "Preferenze",
    "label": "Modificare ordine Home",
    "scope": "own",
    "baseline": "all",
    "privacy": null,
    "adapter": "preferences",
    "requires": [],
    "integrated": false
  },
  {
    "id": "preferences.theme",
    "area": "Preferenze",
    "label": "Modificare tema",
    "scope": "own",
    "baseline": "all",
    "privacy": null,
    "adapter": "preferences",
    "requires": [],
    "integrated": false
  },
  {
    "id": "guide.read",
    "area": "Guida all’uso",
    "label": "Consultare Guida all’uso",
    "scope": "own",
    "baseline": "all",
    "privacy": null,
    "adapter": "guide",
    "requires": [],
    "integrated": false
  },
  {
    "id": "preferences.colors",
    "area": "Preferenze",
    "label": "Gestire colori memorizzati",
    "scope": "own",
    "baseline": "all",
    "privacy": "calendar",
    "adapter": "preferences",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.accounts",
    "area": "Gestione utenti",
    "label": "Consultare account",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.approve",
    "area": "Gestione utenti",
    "label": "Approvare account",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.edit",
    "area": "Gestione utenti",
    "label": "Modificare account",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.reset",
    "area": "Gestione utenti",
    "label": "Disattivare account",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.delete",
    "area": "Gestione utenti",
    "label": "Eliminare account",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.reports_read",
    "area": "Gestione utenti",
    "label": "Consultare segnalazioni",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.reports_review",
    "area": "Gestione utenti",
    "label": "Approvare o rifiutare segnalazioni",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.reports_csv",
    "area": "Gestione utenti",
    "label": "Esportare CSV dei contributi",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.usage",
    "area": "Gestione utenti",
    "label": "Consultare dati d’uso",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.erasures",
    "area": "Gestione utenti",
    "label": "Consultare richieste di cancellazione",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  },
  {
    "id": "admin.backup",
    "area": "Gestione utenti",
    "label": "Scaricare backup cifrato",
    "scope": "global",
    "baseline": "admin",
    "privacy": "administrative",
    "adapter": "admin",
    "requires": [],
    "integrated": false
  }
].map(c=>Object.freeze({...c,requires:Object.freeze(c.requires)})));
export const BY_ID=new Map(CAPABILITIES.map(c=>[c.id,c]));
export const PROFILES=Object.freeze(['sailor','captain','inspector'].flatMap(q=>['member','admin'].map(r=>q+':'+r)));
export function baseline(profile,cap){const [q,r]=profile.split(':');switch(cap.baseline){case 'all':return true;case 'admin':return r==='admin';case 'discussion':return ['captain','inspector'].includes(q);case 'discussionAdmin':return r==='admin'&&['captain','inspector'].includes(q);case 'swap':return ['captain','sailor'].includes(q);default:return false;}}

// Ready means the corresponding management flow has an actual data adapter.
// Scoped resources and other families require their own checked inventory.
// Only these restrictions from v137 can be changed individually. The legacy
// catalogue describes internal adapter checks, not configurable permissions.
export const RULES=Object.freeze([
 {id:'assignments.operations',area:'Assegnazioni',label:'Operatività',baseline:'admin',privacy:'operational',effect:'modificare, copiare e confermare le assegnazioni'},
 {id:'assignments.audit',area:'Assegnazioni',label:'Storico modifiche',baseline:'admin',privacy:'operational',effect:'consultare il registro delle modifiche alle assegnazioni'},
 {id:'documents.manage',area:'Documenti utili',label:'Gestione raccolta',baseline:'admin',privacy:null,effect:'gestire la raccolta dei documenti',note:'La scrittura richiede la presa visione amministrativa. La consultazione dei documenti pubblicati resta invariata.'},
 {id:'discussion.access',area:'Discussioni',label:'Accesso',baseline:'discussion',privacy:'discussion',effect:'accedere alle discussioni e partecipare nei limiti del pubblico autorizzato',note:'Non amplia il pubblico dei messaggi. È necessario il consenso dedicato.'},
 {id:'discussion.management',area:'Discussioni',label:'Moderazione',baseline:'discussionAdmin',privacy:'discussion',effect:'moderare i messaggi che è autorizzato a consultare',note:'Richiede l’accesso alle discussioni.'},
 {id:'catalog.contribute',area:'Calendario turni',label:'Segnalazione turni mancanti',baseline:'swap',privacy:'calendar',effect:'segnalare turni mancanti nel catalogo'}
].map(r=>Object.freeze({...r,scope:'global',integrated:true,requires:[]})));
export const RULE_BY_ID=new Map(RULES.map(r=>[r.id,r]));
const aliases=new Map();
function group(rule,keys){for(const k of keys.split(' '))aliases.set(k,rule);}
group('assignments.operations','assignments.assign assignments.change assignments.correct assignments.remove assignments.copy assignments.confirm');
group('assignments.audit','assignments.history');
group('documents.manage','documents.hidden documents.upload documents.edit documents.replace documents.publish documents.hide documents.reorder documents.delete');
group('discussion.access','discussion.read discussion.history discussion.publish discussion.reply discussion.mark_read discussion.watermark');
group('discussion.management','discussion.moderate');
group('catalog.contribute','catalog.report');
export const ruleFor=key=>RULE_BY_ID.get(key)||RULE_BY_ID.get(aliases.get(key));
export const managementReady=cap=>RULE_BY_ID.has(cap?.id);
