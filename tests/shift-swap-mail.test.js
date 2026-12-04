import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMailDraftLink,formatMailDraft} from '../public/js/shift-swap-mail.js';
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
