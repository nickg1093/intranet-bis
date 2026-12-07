import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initializeAuthorization,createAuthorization} from '../src/services/authorization-policy.js';
import {CAPABILITIES,PROFILES,baseline} from '../src/services/authorization-catalog.js';

function fixture(){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY, professional_role TEXT,role TEXT,active INTEGER,verified INTEGER,approved_at TEXT)");
 const insert=db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)');
 PROFILES.forEach((p,i)=>{const [q,r]=p.split(':');insert.run(i+1,q,r,1,1,'2026-01-01');});
 insert.run(7,'sailor','member',1,1,null);insert.run(8,'captain','member',0,1,'2026-01-01');
 const accepted=new Set(PROFILES.flatMap((p,i)=>['operational','administrative','discussion','calendar','swap'].map(k=>(i+1)+':'+k)));
 initializeAuthorization(db);
 const guard=({context})=>context.block?['Il dato non appartiene al perimetro.']:[];
 const engine=createAuthorization(db,{privacy:(id,purpose)=>accepted.has(id+':'+purpose),guard});
 return {db,engine,accepted,admin:4,member:1};
}
const change=(f,values)=>({targetType:'exception',targetKey:f.member,capability:'weather.read',scope:'*',mode:'deny',reason:'Verifica con dati fittizi',revision:f.engine.revision(),...values});
test('Migrazione iniziale: sei profili e tutte le regole persistenti, senza promozioni o perdita dei default',()=>{
 const f=fixture();try{
  assert.equal(f.db.prepare('SELECT count(*) n FROM authorization_defaults').get().n,PROFILES.length*CAPABILITIES.length);
  for(const [i,p] of PROFILES.entries())for(const cap of CAPABILITIES){
   const row=f.db.prepare("SELECT mode FROM authorization_defaults WHERE profile=? AND capability=? AND scope='*'").get(p,cap.id);
   assert.equal(row.mode,baseline(p,cap)?'allow':'deny');
   if(cap.integrated)assert.equal(f.engine.decide(i+1,cap.id).effective,baseline(p,cap));
  }
  assert.equal(f.engine.decide(7,'weather.read').effective,false);
  assert.equal(f.engine.decide(8,'weather.read').effective,false);
  assert.equal(f.engine.decide(1,'unknown').effective,false);
  f.engine.apply(f.admin,change(f));initializeAuthorization(f.db);
  assert.equal(f.engine.revision(),1);assert.equal(f.engine.decide(f.member,'weather.read').effective,false);
 }finally{f.db.close();}
});
test('Eredità, eccezione positiva reale, revisione concorrente, revoca immediata e ripristino tracciato',()=>{
 const f=fixture();try{
  const c=change(f,{targetType:'default',targetKey:'sailor:member'});
  const preview=f.engine.impact(f.admin,c);assert.equal(preview.accounts,1);
  const event=f.engine.apply(f.admin,c);
  assert.equal(f.engine.decide(1,'weather.read').effective,false);
  assert.equal(f.engine.decide(3,'weather.read').effective,true);
  const grant=f.engine.apply(f.admin,change(f,{mode:'allow'}));
  assert.equal(f.engine.decide(1,'weather.read').effective,true);
  assert.equal(f.engine.decide(1,'weather.read').origin,'Eccezione individuale');
  assert.throws(()=>f.engine.apply(f.admin,c),{status:409});
  assert.equal(f.engine.impact(f.admin,{...c,mode:'allow',revision:f.engine.revision()}).exceptionsUnchanged,1);
  f.engine.apply(f.admin,change(f,{targetType:'default',targetKey:'sailor:member',mode:'allow'}));
  assert.equal(f.engine.decide(1,'weather.read').effective,true);
  const deny=f.engine.apply(f.admin,change(f));assert.equal(f.engine.decide(1,'weather.read').effective,false);
  f.engine.restore(f.admin,deny.eventId,f.engine.revision(),'Ripristino autorizzato');
  assert.equal(f.engine.decide(1,'weather.read').effective,true);
  f.engine.apply(f.admin,change(f,{mode:'inherit'}));
  assert.equal(f.engine.decide(1,'weather.read').origin,'Dalla regola di base');
  assert.equal(f.engine.history(f.admin).items.find(x=>x.restores_event===deny.eventId).next_mode,'allow');
  assert.ok(event.changed&&grant.changed);
 }finally{f.db.close();}
});
test('Vincoli e mandati: nessun grant cosmetico, nessuna autoattribuzione, nessun accesso implicito ai dati',()=>{
 const f=fixture();try{
  assert.throws(()=>f.engine.apply(f.member,change(f,{targetKey:3})),{status:403});
  assert.throws(()=>f.engine.apply(f.admin,change(f,{targetKey:f.admin})),{status:403});
  assert.throws(()=>f.engine.apply(f.admin,change(f,{targetType:'default',targetKey:'captain:admin'})),{status:403});
  assert.throws(()=>f.engine.apply(f.admin,change(f,{capability:'swaps.board_extended',scope:'*',mode:'allow'})),{status:400});
  assert.throws(()=>f.engine.apply(f.admin,change(f,{scope:'1'})),{status:400});
  f.accepted.delete('1:operational');
  assert.equal(f.engine.decide(1,'weather.read').requested,true);
  assert.equal(f.engine.decide(1,'weather.read').effective,false);
  assert.equal(f.engine.decide(1,'weather.read').origin,'Vincolo sui dati');
  f.accepted.add('1:operational');
  assert.equal(f.engine.decide(1,'weather.read','*',{block:true}).effective,false);
  f.db.prepare('DELETE FROM authorization_mandates WHERE actor_id=? AND operation=? AND capability=?').run(f.admin,'exceptions','weather.read');
  assert.throws(()=>f.engine.apply(f.admin,change(f)),{status:403});
  f.db.prepare("UPDATE users SET role='admin' WHERE id=?").run(1);
  assert.throws(()=>f.engine.apply(1,change(f,{targetKey:3})),{status:403});
 }finally{f.db.close();}
});
test('Storico oltre prima pagina, ordinato e filtrato per mandato',()=>{
 const f=fixture();try{
  for(let i=0;i<85;i++)f.engine.apply(f.admin,change(f,{mode:i%2?'allow':'deny'}));
  const p1=f.engine.history(f.admin),p2=f.engine.history(f.admin,{before:p1.nextBefore}),p3=f.engine.history(f.admin,{before:p2.nextBefore});
  assert.deepEqual([p1.items.length,p2.items.length,p3.items.length],[40,40,5]);
  assert.equal(new Set([...p1.items,...p2.items,...p3.items].map(x=>x.id)).size,85);
  assert.equal(p3.nextBefore,null);
  assert.throws(()=>f.engine.history(f.member),{status:403});
  f.db.prepare("DELETE FROM authorization_mandates WHERE actor_id=? AND operation='audit' AND capability='weather.read'").run(f.admin);
  assert.equal(f.engine.history(f.admin).items.length,0);
 }finally{f.db.close();}
});
