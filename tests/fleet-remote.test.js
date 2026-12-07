import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {planFleet} from '../scripts/publish-fleet.mjs';
import {createFleetReader} from '../src/services/fleet-remote.js';
import {syncBoatsRows,parseBoatsCsv,readBoatsFiles} from '../src/services/boats-csv.js';
import {planSeasonal} from '../scripts/publish-seasonal.mjs';
import {bootstrapCsvPackage,shiftTemplate} from '../src/services/shift-catalog.service.js';
import {createSeasonalReader} from '../src/services/seasonal-remote.js';
import {allowanceItems,suggestedAllowances} from '../src/services/shift-allowances.service.js';
test('flotta A → B senza restart, hash, rollback transazione e riferimenti',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ali-fleet-qa-')),db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');
  db.exec('CREATE TABLE boats(id INTEGER PRIMARY KEY,nome TEXT UNIQUE,targa TEXT,portata_passeggeri INTEGER,equipaggio INTEGER,soglia_tronchetto REAL,soglia_scomenzera REAL,soglia_guglie REAL,attributes_json TEXT);CREATE TABLE refs(boat_id INTEGER REFERENCES boats(id))');
  syncBoatsRows(db,parseBoatsCsv('nome;portata_passeggeri;tronchetto\nQA;40;80'));
  const id=db.prepare('SELECT id FROM boats').get().id;db.prepare('INSERT INTO refs VALUES(?)').run(id);
  const pkg=csv=>({schemaVersion:1,csv,columns:{mmsi:{label:'MMSI'}}});
  const first=pkg('nome;portata_passeggeri;tronchetto;vhf_id;mmsi\nQA;40;80;ABC;001234567');
  const a=await planFleet({root,readPackage:async()=>first});assert.equal(a.manifest.report.status,'valid');
  let corrupt=false,persists=0;
  const fetchFn=async url=>{const path=new URL(url).pathname.split('/contents/')[1],raw=readFileSync(join(root,path));if(corrupt&&path.startsWith('fleet/'))raw[0]^=1;return new Response(raw);};
  const reader=createFleetReader({database:db,fetchFn,persist:async()=>{persists++;}});
  const refresh=()=>reader.refresh({force:true}),row=()=>db.prepare('SELECT * FROM boats WHERE id=?').get(id);
  assert.equal((await refresh()).active,a.manifest.active.id);
  assert.equal(JSON.parse(row().attributes_json).find(x=>x.key==='mmsi').value,'001234567');
  assert.equal((await planFleet({root,readPackage:async()=>first})).changed,false);
  const b=await planFleet({root,readPackage:async()=>pkg('nome;portata_passeggeri;tronchetto;vhf_id;nuova\nQA;40;85;DEF;ok')});
  corrupt=true;assert.ok((await refresh()).error);assert.equal(row().soglia_tronchetto,80);
  corrupt=false;assert.equal((await refresh()).active,b.manifest.active.id);assert.equal(row().soglia_tronchetto,85);
  assert.deepEqual(JSON.parse(row().attributes_json).map(x=>x.key),['vhf_id','nuova']);
  const before=row(),bad=await planFleet({root,readPackage:async()=>pkg('nome;portata_passeggeri\nQA;no')});
  assert.equal(bad.manifest.report.status,'error');assert.equal(bad.manifest.active.id,b.manifest.active.id);
  assert.equal((await refresh()).active,b.manifest.active.id);assert.deepEqual(row(),before);
  await planFleet({root,readPackage:async()=>pkg('id;nome;portata_passeggeri\n'+id+';Rinominata;40\n999;Errore;20')});
  assert.ok((await refresh()).error);assert.deepEqual(row(),before);assert.equal(db.prepare('SELECT boat_id FROM refs').get().boat_id,id);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);assert.equal(persists,2);
 }finally{db.close();rmSync(root,{recursive:true,force:true});}
});
test('indennità ricaricate senza riavvio, pacchetto turni e flotta indipendenti',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ali-allowances-qa-'));let reader;
 try{
  const args={root,files:bootstrapCsvPackage.files,download:false,now:'2026-12-07T12:00:00Z'};
  const a=await planSeasonal(args);
  reader=createSeasonalReader({fetchFn:async url=>new Response(readFileSync(join(root,new URL(url).pathname.split('/contents/')[1])))});
  assert.equal((await reader.refresh({force:true})).error,null);
  assert.ok(!allowanceItems.some(x=>x.id==='qa_extra'));
  const files={...args.files,'shift-allowances.csv':args.files['shift-allowances.csv'].trimEnd()+'\nqa_extra;Indennità QA;*;*;*;0;1;07/12/2026;;QA sintetico\n'};
  const b=await planSeasonal({...args,files});assert.equal(b.manifest.csvReport.status,'valid');assert.notEqual(b.manifest.csv.id,a.manifest.csv.id);
  const badFleet=await planFleet({root,readPackage:async()=>({schemaVersion:1,csv:'non valido',columns:{}})});assert.equal(badFleet.manifest.report.status,'error');
  assert.equal((await reader.refresh({force:true})).error,null);assert.ok(allowanceItems.some(x=>x.id==='qa_extra'));
  const date='2026-12-08',code='LAA1';assert.equal(Boolean(suggestedAllowances({code,date,qualification:'captain',paidMinutes:390,template:shiftTemplate(code,date)}).qa_extra),true);
  const goodFleet=await planFleet({root,readPackage:async()=>({schemaVersion:1,csv:'nome;portata_passeggeri\nQA;40',columns:{}})});assert.equal(goodFleet.manifest.report.status,'valid');
  const bad=await planSeasonal({...args,files:{...files,'shift-allowances.csv':'invalid'}});assert.equal(bad.manifest.csvReport.status,'error');assert.equal(bad.manifest.csv.id,b.manifest.csv.id);
 }finally{reader?.close();rmSync(root,{recursive:true,force:true});}
});

test('CSV flotta reale valido senza configurazione obbligatoria',async()=>{
 const {fileURLToPath}=await import('node:url');
 const pkg=await readBoatsFiles(fileURLToPath(new URL('../resources/boats.csv',import.meta.url)));
 const rows=parseBoatsCsv(pkg.csv,pkg.columns);assert.ok(rows.length>0);
 const a=rows.find(x=>x.nome==='ALILAGUNA 1');assert.ok(a);
 const headers=pkg.csv.split(/\r?\n/).find(l=>l.trim()&&!l.startsWith('#')).toLowerCase();
 if(headers.includes('vhf_id')&&headers.includes('mmsi')){
  const attrs=JSON.parse(a.attributes_json);assert.ok(attrs.some(x=>x.key==='vhf_id'));assert.ok(attrs.some(x=>x.key==='mmsi'));
 }
});
