// Device-only presentation preference. Never accept or persist dates, identities,
// filters, account identifiers, drafts, requests or roster data.
const key='ali.swap.roster.mode';
const valid=mode=>mode==='day'||mode==='week'||mode==='month';
export function readRosterView(storage){
 try{const mode=(storage??globalThis.localStorage).getItem(key);return valid(mode)?mode:'day';}catch{return 'day';}
}
export function writeRosterView(mode,storage){
 if(!valid(mode))return false;
 try{(storage??globalThis.localStorage).setItem(key,mode);return true;}catch{return false;}
}
