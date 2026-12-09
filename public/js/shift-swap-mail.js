import {isPendingAssignment,assignmentDescription} from './shift-assignment.js';
// RFC 6068: encode query fields separately and preserve CRLF in the message.
const office='cambioturno@alilaguna.it';
const validAddress=value=>typeof value==='string'&&value.length<=254&&/^[^\s@,;<>?&#%]+@[^\s@,;<>?&#%]+\.[^\s@,;<>?&#%]+$/.test(value);
export function buildMailDraftLink(draft){
 if(!draft||draft.to!==office||(draft.cc!==''&&!validAddress(draft.cc))||typeof draft.subject!=='string'||/[\r\n]/.test(draft.subject)||typeof draft.body!=='string')throw Error('Bozza email non valida.');
 const body=draft.body.replace(/\r\n|\r|\n/g,'\r\n');
 return 'mailto:'+office+'?'+(draft.cc?'cc='+encodeURIComponent(draft.cc)+'&':'')+'subject='+encodeURIComponent(draft.subject)+'&body='+encodeURIComponent(body);
}
export function formatMailDraft(draft){
 buildMailDraftLink(draft);
 return ['A: '+draft.to,...(draft.cc?['Cc: '+draft.cc]:[]),'Oggetto: '+draft.subject,'',draft.body].join('\r\n');
}

 // Public offer announcement: explicit public fields only, never serialize a negotiation.
export function formatOfferAnnouncement(offer,wanted,link){
 const date=d=>d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
 const code=o=>o.kind==='comp_rest'?'RC':o.kind==='rest'?'R':o.code;
 const off=[date(offer.from),isPendingAssignment(offer)?assignmentDescription(offer.code):code(offer),offer.kind==='work'&&!isPendingAssignment(offer)?offer.start_time+'–'+offer.end_time:null].filter(Boolean).join(' · ');
 const criteria=[assignmentDescription(wanted.code),wanted.line,wanted.band&&({morning:'Mattina',afternoon:'Pomeriggio',evening:'Sera'}[wanted.band]),wanted.start&&'inizio dalle '+wanted.start,wanted.start_before&&'inizio entro '+wanted.start_before,wanted.end&&'fine entro '+wanted.end].filter(Boolean);
 const dates=[...new Set(wanted.rest_dates||[wanted.from])].filter(Boolean).sort().map(d=>date(d)+(wanted.comp_rest_dates?.includes(d)?' (RC)':' (R)'));
 const seek=wanted.mode==='same'?'Cerco: un turno nella stessa giornata.':wanted.mode==='rest'?'Cerco un turno '+(dates.length>1?'il '+dates.join(' oppure il '):'il '+dates[0])+'.':'Cerco: un turno nel periodo '+date(wanted.from)+' – '+date(wanted.to)+'.';
 return ['Cerco un cambio turno.','Offro: '+off,seek,...(criteria.length?['Vincoli: '+criteria.join(' · ')]:[]),'','Per proporre un cambio, apri l’offerta:',link].join('\n');
}
