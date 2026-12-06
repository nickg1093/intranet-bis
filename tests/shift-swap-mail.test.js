import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMailDraftLink,formatMailDraft,formatOfferAnnouncement} from '../public/js/shift-swap-mail.js';
const draft={to:'cambioturno@alilaguna.it',cc:'nome+turni@example.invalid',subject:'Cambio riposo – 08/12 & 09/12',body:'Buongiorno,\nLAA1 → LAA2; attività & 100%\r\nGrazie.'};
test('Mailto: correct RFC 6068 fields, Unicode, CRLF and no extra headers',()=>{
 const href=buildMailDraftLink(draft),url=new URL(href);
 assert.equal(url.protocol,'mailto:');assert.equal(url.pathname,draft.to);
 assert.equal(url.searchParams.get('cc'),draft.cc);assert.equal(url.searchParams.get('subject'),draft.subject);
 assert.equal(url.searchParams.get('body'),'Buongiorno,\r\nLAA1 → LAA2; attività & 100%\r\nGrazie.');
 assert.deepEqual([...url.searchParams.keys()],['cc','subject','body']);assert.match(href,/%0D%0A/);
 assert.match(formatMailDraft(draft),/Cc: nome\+turni@example\.invalid/);
 for(const invalid of [{...draft,to:'other@example.invalid'},{...draft,cc:'a@example.invalid\r\nbcc:b@example.invalid'},{...draft,subject:'Hi\r\nBcc: other@example.invalid'}])assert.throws(()=>buildMailDraftLink(invalid));
});

test('WhatsApp: public offer only, alternative days and rest codes, no extra data',()=>{
 const offer={from:'2026-12-11',kind:'work',code:'LAA2',start_time:'10:15',end_time:'18:10',note:'PRIVATE',name:'PRIVATE'};
 const link='https://example.invalid/cambi?richiesta=demo';
 const text=formatOfferAnnouncement(offer,{mode:'rest',from:'2026-12-19',rest_dates:['2026-12-20','2026-12-19'],comp_rest_dates:['2026-12-19'],email:'PRIVATE'},link);
 assert.equal(text,['Cerco un cambio turno.','Offro: 11/12/2026 · LAA2 · 10:15–18:10','Cerco un turno il 19/12/2026 (RC) oppure il 20/12/2026 (R).','','Per proporre un cambio, apri l’offerta:',link].join('\n'));
 const same=formatOfferAnnouncement({...offer,start_time:'18:00',end_time:'00:20'},{mode:'same',start:'06:00',end:'19:30'},link);
 assert.match(same,/18:00–00:20/);assert.match(same,/stessa giornata/);assert.match(same,/Vincoli: inizio dalle 06:00 · fine entro 19:30/);assert.doesNotMatch(same,/PRIVATE|\+1 giorno/);
});
