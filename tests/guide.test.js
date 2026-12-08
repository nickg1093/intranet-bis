import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {guideGroups,guideEntryCount} from '../public/js/guide-catalog.js';
import {guideAllowed,searchGuide} from '../public/js/guide-ui.js';
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=['public/index.html','public/login.html','src/views/ordinanze.html'].map(source).join('\n');
const dynamic=['public/js/privacy-ui.js','public/js/choice-picker.js','public/js/notifications-ui.js'].map(source).join('\n');
const admin={id:1,role:'admin',professional_role:'captain'},sailor={id:2,role:'member',professional_role:'sailor'},captain={id:3,role:'member',professional_role:'captain'},inspector={id:4,role:'member',professional_role:'inspector'};
const records=guideGroups.flatMap(g=>g.entries.map(e=>({group:g,entry:e})));
function anchored(selector){
 if(selector.startsWith('#')){const id=selector.slice(1).split(' ')[0];if(html.includes('id="'+id+'"'))return true;if(id.endsWith('-trigger'))return html.includes('id="'+id.slice(0,-8)+'"')&&dynamic.includes('trigger');return false;}
 if(selector==='[aria-label="Privacy e consensi"]')return dynamic.includes("setAttribute('aria-label','Privacy e consensi')");
 if(selector.startsWith('[')||selector.includes('['))return html.includes(selector.replace(/^.*?\[/,'').replace(/\]$/,''))||dynamic.includes(selector.replace(/^.*?\[/,'').replace(/\]$/,''));
 if(selector.startsWith('.'))return html.includes(selector.slice(1));
 return false;
}
test('Guida: inventario delle viste, identificatori stabili, schede complete e riferimenti esistenti',()=>{
 assert.ok(guideEntryCount>=55);assert.equal(new Set(records.map(x=>x.entry.id)).size,records.length);
 for(const [,view] of source('public/index.html').matchAll(/data-view="([^"]+)"/g))assert.ok(guideGroups.some(g=>g.view===view),view);
 assert.ok(guideGroups.some(g=>g.view==='ordinanze'));
 for(const {group,entry:e} of records){assert.ok(e.id.startsWith(group.id+'-'));assert.ok(e.purpose&&e.path&&e.after&&e.title);assert.ok(e.steps.length>=3&&e.steps.length<=5,e.id);assert.ok(anchored(e.anchor),e.id+' '+e.anchor);for(const [target] of e.tour||[])assert.ok(anchored(target),e.id+' '+target);assert.ok(source('docs/guide-coverage.md').includes(e.id),e.id);}
 assert.match(html,/id="btn-guide"[^>]+aria-label="Guida all’uso"/);assert.doesNotMatch(source('public/js/onboarding.js'),/guide-overlay|guide-target/);
});
test('Guida: ricerca per compito, ruoli e separazione della conferma del cambio',()=>{
 const ids=(q,a)=>searchGuide(q,a).map(x=>x.entry.id);
 assert.ok(ids('inserire un turno',sailor).includes('calendario-add'));
 assert.ok(ids('cambio due date',captain).includes('cambi-multi'));
 for(const q of ['spostare riposo','R','RC'])assert.ok(ids(q,captain).includes('cambi-spostare-riposo'),q);
 assert.ok(ids('stesso giorno',captain).includes('cambi-stessa-giornata'));
 assert.ok(ids('modificare un account',admin).includes('admin-edit'));assert.ok(!ids('modificare un account',captain).includes('admin-edit'));
 assert.match(records.find(x=>x.entry.id==='cambi-email').entry.steps[0],/chi ha pubblicato l’offerta/);
 assert.ok(ids('barca',admin).includes('flotta-boat'));assert.ok(ids('barca',admin).includes('orari-change'));
 assert.ok(ids('pdf',sailor).includes('documenti-open'));
 assert.ok(ids('barca',sailor).includes('orari-assignments'));assert.ok(!ids('barca',sailor).includes('orari-change'));
 assert.ok(!ids('',inspector).includes('cambi-multi'));assert.ok(!ids('',sailor).includes('flotta-discussion'));assert.ok(ids('',captain).includes('flotta-discussion'));
 assert.ok(ids('',admin).includes('admin-approve'));assert.ok(!ids('',captain).includes('admin-approve'));
 assert.ok(searchGuide('',null).every(x=>x.entry.access==='guest'));
 assert.ok(records.filter(x=>x.entry.access==='admin').every(x=>!guideAllowed(x.entry,sailor)));
 const mail=records.find(x=>x.entry.id==='cambi-email').entry;assert.match(mail.steps.join(' '),/aprire o copiare la bozza non aggiorna i calendari/);assert.match(mail.after,/Non è prova di consegna/);
});

test('Guida: eccezioni individuali senza modificare ruolo o qualifica',()=>{const entries=Object.fromEntries(records.map(x=>[x.entry.id,x.entry]));const delegated={...sailor,individual_access:{'assignments.operations':true,'assignments.audit':false,'documents.manage':true,'discussion.access':true,'catalog.contribute':false}};assert.ok(guideAllowed(entries['orari-change'],delegated));assert.ok(!guideAllowed(entries['orari-history'],delegated));assert.ok(guideAllowed(entries['documenti-manage'],delegated));assert.ok(guideAllowed(entries['flotta-discussion'],delegated));assert.ok(!guideAllowed(entries['calendario-report'],delegated));assert.ok(!guideAllowed(entries['admin-permissions'],delegated));});

test('Guida: percorso diretto dei permessi, anteprima automatica e annullamento',()=>{const e=records.find(x=>x.entry.id==='admin-permissions').entry;const steps=e.steps.join(' ');assert.match(steps,/tocca la riga/);assert.match(steps,/Usa la regola del ruolo o della qualifica/);assert.match(steps,/anteprima automatica/);assert.match(steps,/Salva modifica/);assert.match(steps,/Annulla/);assert.doesNotMatch(steps,/Verifica modifica|Modifica permesso|Salva permesso/);});

test('Guida GTFS: comandi reali, anteprima e accesso amministrativo',()=>{const e=records.find(x=>x.entry.id==='admin-gtfs').entry;assert.ok(guideAllowed(e,admin));assert.ok(!guideAllowed(e,sailor));for(const label of ['Verifica aggiornamenti','Seleziona ZIP','Verifica file','Importa GTFS','Annulla'])assert.ok(e.steps.join(' ').includes(label),label);assert.ok(searchGuide('GTFS',admin).some(x=>x.entry.id===e.id));});
