import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {parseBoatsCsv,syncBoatsFromCsv} from '../src/services/boats-csv.js';
import {exposeBoat} from '../src/routes/boats.routes.js';

test('CSV supplementare: separatori, BOM, righe quotate, tipi e intestazioni',()=>{
  const schema={lunghezza:{label:'Lunghezza',type:'number',unit:'m'},radio:{type:'boolean'},data:{type:'date'},interno:{visible:false}};
  const [boat]=parseBoatsCsv('\uFEFFnome;portata_passeggeri;lunghezza;radio;data;interno;Testo libero\n"Unità; uno";45;12,5;sì;2026-11-24;x;"nota\nsu due righe"',schema);
  const attributes=JSON.parse(boat.attributes_json);
  assert.equal(attributes.find(x=>x.key==='lunghezza').value,12.5);
  assert.equal(attributes.find(x=>x.key==='radio').value,true);
  assert.equal(attributes.find(x=>x.key==='testo_libero').value,'nota\nsu due righe');
  assert.equal(exposeBoat(boat).attributes.some(x=>x.key==='interno'),false);
  for(const separator of [',','\t',';'])assert.equal(parseBoatsCsv(['nome','portata_passeggeri','nuova'].join(separator)+'\n'+['Prova','20','abc'].join(separator))[0].nome,'Prova');
  for(const text of ['nome;portata_passeggeri;x;x\nA;1;a;b','nome;portata_passeggeri\n"A;1','nome;portata_passeggeri\nA;1;extra'])assert.throws(()=>parseBoatsCsv(text));
  for(const [key,value] of [['lunghezza','NaN'],['radio','forse'],['data','2026-02-31']])
    assert.throws(()=>parseBoatsCsv(`nome;portata_passeggeri;${key}\nA;20;${value}`,schema));
  assert.throws(()=>parseBoatsCsv('nome;portata_passeggeri\nA;20',{equipaggio:{type:'text'}}));
});
test('importazione atomica: colonne aggiunte/rimosse, ID e riferimenti invariati, nessuna regola operativa dedotta',async()=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'boats-extensible-')),db=new Database(':memory:');
  try{
    db.pragma('foreign_keys=ON');
    db.exec(`CREATE TABLE boats(id INTEGER PRIMARY KEY,nome TEXT UNIQUE,targa TEXT,portata_passeggeri INTEGER,equipaggio INTEGER,soglia_tronchetto REAL,soglia_scomenzera REAL,soglia_guglie REAL);
      CREATE TABLE favorites(boat_id INTEGER REFERENCES boats(id));
      INSERT INTO boats VALUES(7,'Originale','VE-7',40,2,85,60,80);INSERT INTO favorites VALUES(7);`);
    const file=path.join(directory,'boats.csv');
    await writeFile(file,'id;nome;targa;portata_passeggeri;tronchetto;nuova_soglia;potenza\n7;Nuovo nome;VE-7;40;85;15;200');
    await syncBoatsFromCsv(db,file);let boat=exposeBoat(db.prepare('SELECT * FROM boats').get());
    assert.equal(boat.id,7);assert.equal(boat.nome,'Nuovo nome');assert.equal(boat.soglia_tronchetto,85);
    assert.equal(boat.attributes.find(x=>x.key==='nuova_soglia').value,'15');assert.equal(boat.soglia_guglie,null);
    const count=db.prepare('SELECT total_changes() AS n').get().n;await syncBoatsFromCsv(db,file);assert.equal(db.prepare('SELECT total_changes() AS n').get().n,count);
    await writeFile(file,'id;nome;portata_passeggeri;nuova\n7;Nuovo nome;40;');await syncBoatsFromCsv(db,file);
    boat=exposeBoat(db.prepare('SELECT * FROM boats').get());assert.deepEqual(boat.attributes.map(x=>[x.key,x.value]),[['nuova',null]]);
    const before=db.prepare('SELECT * FROM boats').all();
    await writeFile(file,'id;nome;portata_passeggeri\n7;Rinominata;40\n99;Errore;20');
    await assert.rejects(syncBoatsFromCsv(db,file),/id inesistente/);assert.deepEqual(db.prepare('SELECT * FROM boats').all(),before);
    assert.deepEqual(db.pragma('foreign_key_check'),[]);assert.equal(db.prepare('SELECT boat_id FROM favorites').get().boat_id,7);
  }finally{db.close();await rm(directory,{recursive:true,force:true});}
});
