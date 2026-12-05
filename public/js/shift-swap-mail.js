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
