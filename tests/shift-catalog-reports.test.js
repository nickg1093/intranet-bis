import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCatalogReport,catalogConflict,catalogCsv} from '../src/services/shift-catalog-report-validation.js';
import {shiftCatalog,shiftTemplate,setCatalogAdditions,catalogFields} from '../src/services/shift-catalog.service.js';
const example={linea:'Arancio',codice:'ZZTEST9',inizio:'18:00',fine:'00:20',ore_retribuite:'06:20',valido_dal:'2026-12-10',valido_al:'2026-12-31'};
test('Contributi: dati validi, mezzanotte, validità, CSV e input ostili',()=>{
 const row=normalizeCatalogReport(example,{approval:true});
 assert.equal(row.codice,'ZZTEST9');assert.equal(row.cavana,'');assert.equal(row.fonte,'Contributo verificato da amministratore');
 assert.throws(()=>normalizeCatalogReport({...example,ore_retribuite:'06:21'}));
 assert.throws(()=>normalizeCatalogReport({...example,inizio:'18:00',fine:'18:00'}));
 assert.throws(()=>normalizeCatalogReport({...example,valido_dal:'2026-02-30'}));
 assert.equal(normalizeCatalogReport({...example,valido_al:''},{approval:true}).valido_al,'');
 assert.equal(normalizeCatalogReport({...example,valido_dal:'',valido_al:''},{approval:true}).valido_dal,'');
 assert.equal(catalogConflict({...row,valido_dal:'',valido_al:''},[{...row,valido_dal:'2027-01-01',valido_al:'2027-01-02'}]),true);
 assert.doesNotThrow(()=>normalizeCatalogReport({...example,valido_dal:'',valido_al:''}));
 for(const attivita of ['=SUM(A1)','+test',';extra','test\nrow','"test"'])assert.throws(()=>normalizeCatalogReport({...example,attivita}));
 assert.equal(catalogCsv([row]).split('\r\n')[0],catalogFields.join(';'));
 assert.equal(catalogCsv([row]).split('\r\n')[1].split(';').length,catalogFields.length);
 assert.equal(catalogConflict(row,[{...row,valido_dal:'2026-12-31',valido_al:'2027-01-01'}]),true);
 assert.equal(catalogConflict(row,[{...row,valido_dal:'2027-01-01',valido_al:'2027-01-02'}]),false);
});
test('Catalogo: integrazioni approvate, CSV originale prioritario e ricarica idempotente',()=>{
 const original=shiftCatalog.slice(),row=normalizeCatalogReport(example,{approval:true});
 try{
  assert.equal(shiftTemplate(row.codice,row.valido_dal),null);
  assert.equal(setCatalogAdditions([row,row]).length,1);
  assert.deepEqual(shiftTemplate(row.codice,row.valido_dal),row);
  assert.equal(shiftCatalog.length,original.length+1);
  assert.equal(setCatalogAdditions([row]).length,1);
  assert.equal(shiftCatalog.length,original.length+1);
  const known={...original[0],inizio:'03:00'};
  assert.equal(setCatalogAdditions([known]).length,0);
  assert.deepEqual(shiftCatalog,original);
 }finally{setCatalogAdditions([]);}
});
