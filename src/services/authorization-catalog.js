// Fixed internal action checks. Only RULES below are configurable.
export const CAPABILITIES=Object.freeze([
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
  }
].map(c=>Object.freeze({...c,requires:Object.freeze(c.requires)})));
export const BY_ID=new Map(CAPABILITIES.map(c=>[c.id,c]));
export function baseline(profile,cap){const [q,r]=profile.split(':');switch(cap.baseline){case 'all':return true;case 'admin':return r==='admin';case 'discussion':return ['captain','inspector'].includes(q);case 'discussionAdmin':return r==='admin'&&['captain','inspector'].includes(q);case 'swap':return ['captain','sailor'].includes(q);default:return false;}}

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

