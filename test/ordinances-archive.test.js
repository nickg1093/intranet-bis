import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mergeArchive,emptyArchive,readArchive} from '../src/services/ordinances-archive.js';
import {combineOrdinances} from '../src/services/ordinances-snapshot.js';
const at='2026-12-04T10:00:00.000Z',later='2026-12-05T10:00:00.000Z';
const record={id:'laguna:77/2026:/wp-content/uploads/a.pdf',source:'laguna',url:'https://www.autoritalaguna.it/wp-content/uploads/a.pdf',number:'77/2026',description:'Canale San Cristoforo',sha256:'a'.repeat(64),analysis:{relevance:'area di possibile interesse',evidence:[{page:1,text:'Velocità minima'}],periods:[],zones:['San Cristoforo']},extraction:'testo estratto'};
const batch=(records,checkedAt=at)=>({source:'laguna',checkedAt,records});
test('archive retains absent documents and different revisions without implying validity',()=>{
 let a=mergeArchive(emptyArchive(),batch([record]));
 a=mergeArchive(a,batch([],later));assert.equal(a.records.length,1);assert.equal(a.records[0].lastSeen,at);
 a=mergeArchive(a,batch([{...record,sha256:'b'.repeat(64)}],later));assert.equal(a.records.length,2);
 assert.ok(a.records.every(r=>r.validity==='da verificare'));
});
test('failed extraction does not overwrite prior evidence',()=>{
 const a=mergeArchive(mergeArchive(emptyArchive(),batch([record])),batch([{...record,sha256:null,analysis:null,extraction:'non disponibile'}],later));
 assert.equal(a.records.length,1);assert.equal(a.records[0].analysis.evidence[0].text,'Velocità minima');
});
test('rejects external URLs, invalid batch and source mismatch',()=>{
 for(const r of [{...record,url:'https://evil.example/a.pdf'},{...record,source:'comune'}])assert.throws(()=>mergeArchive(emptyArchive(),batch([r])));
 assert.throws(()=>mergeArchive(emptyArchive(),batch([record],'today')));
});
test('read-only API fallback retains live snapshot on malformed archive',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ordinance-archive-test-'));
 try{
  const path=join(dir,'archive.json'),snapshot={records:[],partial:true};
  await writeFile(path,JSON.stringify(mergeArchive(emptyArchive(),batch([record]))));
  assert.equal((await readArchive(path)).records.length,1);
  const old=await combineOrdinances(snapshot,path);assert.equal(old.records[0].archived,true);
  const live=await combineOrdinances({records:[{...record,analysis:undefined}]},path);
  assert.equal(live.records[0].previousAnalysis.evidence[0].page,1);assert.equal(live.records[0].analysis,undefined);
  await writeFile(path,'invalid');
  assert.equal((await combineOrdinances(snapshot,path)).archiveStatus,'archivio non disponibile');
  assert.equal((await combineOrdinances(snapshot,'')).archiveStatus,'non configurato');
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('municipal archive keeps uncertain documents and preserves declared dates',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ordinance-municipal-'));
 try{
  const path=join(dir,'archive.json'),base={source:'comune',id:'comune:3585251',number:'452',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica=3585251',title:'Lavori',published:'12/06/2026',declaredStart:'12/06/2026',declaredEnd:'17/06/2026',attachmentNames:['Riva_CadiDio2026_signed.pdf']};
  const b={source:'comune',checkedAt:at,records:[{...base,analysis:{relevance:'riferimento alla linea',hours:[{start:'22:30',end:'05:30',page:1,text:'Dalle 22:30 alle 05:30'}],references:[{number:'12/2026',action:'proroga',page:1,text:'Proroga ordinanza n. 12/2026'}]}},{...base,id:'comune:3585252',analysis:{relevance:'da verificare'},declaredEnd:'31/02/2026'}]};
  const a=mergeArchive(emptyArchive(),b);
  assert.equal(a.records[1].declaredEnd,null);
  await writeFile(path,JSON.stringify(a));
  const result=await combineOrdinances({records:[]},path);
  assert.equal(result.records.length,2);assert.equal(result.pending.comune,2);
  assert.equal(result.records[0].declaredEnd,'17/06/2026');
  assert.equal(result.records[0].analysis.hours[0].overnight,true);
  assert.equal(result.records[0].analysis.references[0].number,'12/2026');
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('unchanged municipal index retains verified detail dates, changed title does not',()=>{
 const base={source:'comune',id:'comune:1',number:'1',title:'Traffico acqueo Murano',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica=1',published:'04/12/2026',ambito:'Traffico acqueo',luogo:'Murano'};
 const detail={...base,declaredStart:'04/12/2026',declaredEnd:'10/12/2026',detailCheckedAt:at};
 const b=records=>({source:'comune',checkedAt:later,records});
 const first=mergeArchive(emptyArchive(),{...b([detail]),checkedAt:at});
 const next=mergeArchive(first,b([base]));assert.equal(next.records[0].declaredEnd,'10/12/2026');assert.equal(next.records[0].detailCheckedAt,at);assert.equal(next.records[0].lastSeen,later);
 const changed=mergeArchive(next,b([{...base,title:'Modifica traffico acqueo Murano'}]));assert.equal(changed.records[0].declaredEnd,null);
});
