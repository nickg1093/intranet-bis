import {BY_ID,CAPABILITIES,CAPABILITY_CATALOG_VERSION,PROFILES,baseline,managementReady} from './authorization-catalog.js';

const fail=(status,message)=>{throw Object.assign(Error(message),{status,code:'AUTHORIZATION_POLICY'});};
const idOf=v=>Number.isSafeInteger(v)&&v>0;
const profileOf=u=>u?.professional_role+':'+u?.role;
const active=u=>u?.active===1&&u.verified===1&&Boolean(u.approved_at);
const validateScope=(cap,scope)=>{
 if(scope==='*')return;
 if(cap.scope==='boat'&&typeof scope==='string'&&/^[1-9]\d{0,14}$/.test(scope))return;
 if(cap.scope==='document'&&typeof scope==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scope))return;
 fail(400,'Perimetro non previsto per questa azione.');
};
const lookup=(db,id)=>db.prepare('SELECT id,professional_role,role,active,verified,approved_at FROM users WHERE id=?').get(id);

// La migrazione usa la stessa transazione dell'archivio SQLite; non si riscrivono
// mai i default già presenti. Un nuovo catalogo richiede una migrazione esplicita.
export function initializeAuthorization(db){
 db.transaction(()=>{
  db.exec(`CREATE TABLE IF NOT EXISTS authorization_state(
    singleton INTEGER PRIMARY KEY CHECK(singleton=1),catalog_version INTEGER NOT NULL,revision INTEGER NOT NULL CHECK(revision>=0));
   CREATE TABLE IF NOT EXISTS authorization_defaults(
    profile TEXT NOT NULL,capability TEXT NOT NULL,scope TEXT NOT NULL,mode TEXT NOT NULL CHECK(mode IN ('allow','deny')),
    PRIMARY KEY(profile,capability,scope));
   CREATE TABLE IF NOT EXISTS authorization_exceptions(
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,capability TEXT NOT NULL,scope TEXT NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('allow','deny')),PRIMARY KEY(user_id,capability,scope));
   CREATE TABLE IF NOT EXISTS authorization_mandates(
    actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,operation TEXT NOT NULL CHECK(operation IN ('defaults','exceptions','audit')),
    capability TEXT NOT NULL,scope TEXT NOT NULL,PRIMARY KEY(actor_id,operation,capability,scope));
   CREATE TABLE IF NOT EXISTS authorization_events(
    id INTEGER PRIMARY KEY AUTOINCREMENT,revision INTEGER NOT NULL,actor_id INTEGER NOT NULL,
    target_type TEXT NOT NULL,target_key TEXT NOT NULL,capability TEXT NOT NULL,scope TEXT NOT NULL,
    previous_mode TEXT NOT NULL,next_mode TEXT NOT NULL,reason TEXT NOT NULL,restores_event INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
   CREATE INDEX IF NOT EXISTS idx_authorization_events_revision ON authorization_events(revision,id);
   CREATE INDEX IF NOT EXISTS idx_authorization_events_target ON authorization_events(target_type,target_key,id);
  `);
  const state=db.prepare('SELECT * FROM authorization_state WHERE singleton=1').get();
  if(state){if(state.catalog_version!==CAPABILITY_CATALOG_VERSION)fail(503,'Versione catalogo autorizzazioni non compatibile.');return;}
  db.prepare('INSERT INTO authorization_state VALUES(1,?,0)').run(CAPABILITY_CATALOG_VERSION);
  const seed=db.prepare("INSERT INTO authorization_defaults(profile,capability,scope,mode) VALUES(?,?,'*',?)");
  for(const profile of PROFILES)for(const cap of CAPABILITIES)seed.run(profile,cap.id,baseline(profile,cap)?'allow':'deny');
  // I mandati sono distinti dai diritti operativi: non si eredita il mandato
  // diventando amministratore. L'integrazione con il ciclo di vita account è
  // obbligatoria prima di esporre qualsiasi comando di modifica.
  const grant=db.prepare("INSERT INTO authorization_mandates VALUES(?,?,?,'*')");
  for(const u of db.prepare("SELECT id FROM users WHERE role='admin' AND active=1 AND verified=1 AND approved_at IS NOT NULL").all()){
   for(const cap of CAPABILITIES)for(const operation of ['defaults','exceptions','audit'])grant.run(u.id,operation,cap.id);
  }
 })();
}

export function createAuthorization(db,{privacy=()=>false,guard=()=>['Vincoli sui dati non verificati.']}={}){
 const revision=()=>db.prepare('SELECT revision FROM authorization_state WHERE singleton=1').get()?.revision;
 const raw=(u,key,scope,override=null)=>{
  const cap=BY_ID.get(key);
  if(!cap||!active(u)||!PROFILES.includes(profileOf(u)))return {allowed:false,origin:'Vincolo sui dati',mode:'deny',reasons:['Account non disponibile o azione sconosciuta.']};
  validateScope(cap,scope);
  const exception=db.prepare('SELECT mode FROM authorization_exceptions WHERE user_id=? AND capability=? AND scope=?');
  const defaults=db.prepare('SELECT mode FROM authorization_defaults WHERE profile=? AND capability=? AND scope=?');
  // Precedenza esplicita: eccezione specifica > eccezione generale >
  // base specifica > base generale. La base mancante non autorizza.
  for(const [stmt,owner,origin] of [[exception,u.id,'Eccezione individuale'],[defaults,profileOf(u),'Dalla regola di base']]){
   const rowAt=at=>{
    if(override&&override.cap.id===key&&override.targetKey===owner&&override.scope===at&&override.targetType===(origin==='Eccezione individuale'?'exception':'default'))return override.mode==='inherit'?null:{mode:override.mode};
    return stmt.get(owner,key,at);
   };
   const exact=rowAt(scope),general=scope==='*'?null:rowAt('*');
   const row=exact||general;if(row)return {allowed:row.mode==='allow',origin,mode:row.mode,scope:exact?scope:'*',reasons:row.mode==='deny'?['Regola di accesso negativa.']:[]};
  }
  return {allowed:false,origin:'Dalla regola di base',mode:'deny',reasons:['Regola assente.']};
 };
 function decide(userId,key,scope='*',context={},override=null){
  const u=lookup(db,userId),cap=BY_ID.get(key),policy=raw(u,key,scope,override);
  const result={capability:key,revision:revision(),...policy,requested:policy.allowed,effective:false};
  if(!policy.allowed)return result;
  // Gli ambiti non globali richiedono un adattatore che verifichi il record.
  // Una decisione generale non è una lista di risorse autorizzate.
  const reasons=[];
  if(!cap.integrated)reasons.push('Adattatore non ancora attivo: autorizzazione non pubblicabile.');
  if(cap.privacy&&!privacy(userId,cap.privacy))reasons.push('Presa visione o consenso mancante: '+cap.privacy+'.');
  // La regola operativa non può ampliare proprietà, pubblico, consenso,
  // titolarità o stato dei dati. Il chiamante è un adattatore server fidato.
  const data=guard({user:u,capability:cap,scope,context});
  if(!Array.isArray(data))reasons.push('Vincoli sui dati non verificati.');
  else reasons.push(...data);
  for(const dep of cap.requires){
   const parentScope=BY_ID.get(dep)?.scope===cap.scope?scope:'*';
   const parent=decide(userId,dep,parentScope,context,override);
   if(!parent.effective)reasons.push('Richiede '+BY_ID.get(dep)?.label+'.');
  }
  return {...result,effective:reasons.length===0,origin:reasons.length?'Vincolo sui dati':result.origin,reasons};
 }
 // Questi perimetri sono candidati: l'adattatore deve ancora verificare il dato.
 function potentialScopes(userId,key,{ignorePrivacy=false}={}){
  const u=lookup(db,userId),cap=BY_ID.get(key);
  if(!cap?.integrated||!active(u)||!PROFILES.includes(profileOf(u))||(!ignorePrivacy&&cap.privacy&&!privacy(userId,cap.privacy)))return [];
  const values=new Set(['*',...db.prepare('SELECT scope FROM authorization_defaults WHERE profile=? AND capability=?').all(profileOf(u),key).map(x=>x.scope),
   ...db.prepare('SELECT scope FROM authorization_exceptions WHERE user_id=? AND capability=?').all(userId,key).map(x=>x.scope)]);
  return [...values].filter(scope=>raw(u,key,scope).allowed);
 }
 function mandate(actor,operation,key,scope){
  if(!active(actor)||!privacy(actor.id,'administrative'))return false;
  const stmt=db.prepare('SELECT 1 FROM authorization_mandates WHERE actor_id=? AND operation=? AND capability=? AND scope=?');
  return Boolean(stmt.get(actor.id,operation,key,scope)||(scope!=='*'&&stmt.get(actor.id,operation,key,'*')));
 }
 function validate(actorId,change){
  const actor=lookup(db,actorId),cap=BY_ID.get(change?.capability);
  if(!cap||!cap.integrated)fail(400,'Azione non pronta per la gestione amministrativa.');
  const {targetType,targetKey,scope='*',mode}=change;
  validateScope(cap,scope);
  if(!['default','exception'].includes(targetType)||!['allow','deny','inherit'].includes(mode))fail(400,'Regola non valida.');
  if(targetType==='default'){
   if(!PROFILES.includes(targetKey)||mode==='inherit'&&scope==='*')fail(400,'Regola di base non valida.');
   // L'utente non può usare il profilo collettivo per attribuire a se stesso
   // un diritto. Per prudenza la propria base richiede un altro gestore.
   if(profileOf(actor)===targetKey)fail(403,'La propria regola di base richiede un altro gestore.');
  }else if(!idOf(targetKey)||targetKey===actorId||!active(lookup(db,targetKey)))fail(403,'Account destinatario non disponibile o modifica propria.');
  if(!mandate(actor,targetType==='default'?'defaults':'exceptions',cap.id,scope))fail(403,'Mandato insufficiente per questo perimetro.');
  return {actor,cap,targetType,targetKey,scope,mode};
 }
 function existing(v){
  const table=v.targetType==='default'?'authorization_defaults':'authorization_exceptions',column=v.targetType==='default'?'profile':'user_id';
  return {table,column,mode:db.prepare('SELECT mode FROM '+table+' WHERE '+column+'=? AND capability=? AND scope=?').get(v.targetKey,v.cap.id,v.scope)?.mode||'inherit'};
 }
 // Anteprima pura: stessa decisione, inclusi privacy, precedenza e dipendenze.
 function impact(actorId,change){
  const v=validate(actorId,change),old=existing(v);
  if(change.revision!==revision())fail(409,'Le regole sono cambiate. Rileggere il riepilogo.');
  const users=v.targetType==='exception'?[lookup(db,v.targetKey)]:db.prepare('SELECT id,professional_role,role,active,verified,approved_at FROM users WHERE active=1 AND verified=1 AND approved_at IS NOT NULL').all().filter(u=>profileOf(u)===v.targetKey);
  let exceptionsUnchanged=0,accounts=0,gained=0,lost=0,before=null,after=null;
  for(const u of users){
   const b=decide(u.id,v.cap.id,v.scope),a=decide(u.id,v.cap.id,v.scope,{},v);
   if(v.targetType==='exception'){before=b;after=a;}
   if(b.effective!==a.effective){accounts++;a.effective?gained++:lost++;}
   if(v.targetType==='default'&&b.origin==='Eccezione individuale'&&b.effective===a.effective)exceptionsUnchanged++;
  }
  return {revision:revision(),previous:old.mode,next:v.mode,accounts,exceptionsUnchanged,gained,lost,total:users.length,before,after};
 }
 // L'interfaccia legge regole e risultati dal resolver, senza ricostruire i default nel browser.
 function panel(actorId,{targetType,targetKey}){
  const actor=lookup(db,actorId);
  if(!active(actor)||!privacy(actorId,'administrative'))fail(403,'Gestione permessi non autorizzata.');
  const op=targetType==='exception'?'exceptions':targetType==='default'?'defaults':null;
  if(!op)fail(400,'Destinatario non valido.');
  const target=targetType==='exception'?lookup(db,targetKey):null;
  if(targetType==='exception'&&!active(target)||targetType==='default'&&!PROFILES.includes(targetKey))fail(404,'Destinatario non disponibile.');
  const entries=[];
  for(const cap of CAPABILITIES){
   // Per le risorse specifiche il futuro adattatore dovrà fornire un inventario verificato.
   if(!mandate(actor,op,cap.id,'*')&&!mandate(actor,'audit',cap.id,'*'))continue;
   const mode=existing({targetType,targetKey,cap,scope:'*'}).mode;
   const decision=target?decide(target.id,cap.id):null;
   const ready=managementReady(cap);
   const editable=ready&&mandate(actor,op,cap.id,'*')&&(target?target.id!==actorId:profileOf(actor)!==targetKey);
   entries.push({id:cap.id,area:cap.area,label:cap.label,scope:cap.scope,integrated:cap.integrated,ready,editable,mode,decision:ready?decision:null});
  }
  if(!entries.length)fail(403,'Mandato di consultazione assente.');
  return {revision:revision(),targetType,targetKey,profile:target?profileOf(target):targetKey,entries,canAudit:!!db.prepare("SELECT 1 FROM authorization_mandates WHERE actor_id=? AND operation='audit' LIMIT 1").get(actorId)};
 }
 const apply=db.transaction((actorId,body,restoreId=null)=>{
  if(!idOf(actorId)||!Number.isSafeInteger(body?.revision)||body.revision!==revision())fail(409,'Le regole sono cambiate. Rileggere il riepilogo.');
  if(typeof body.reason!=='string'||body.reason.trim().length<5||body.reason.trim().length>500)fail(400,'Motivazione obbligatoria (5–500 caratteri).');
  const v=validate(actorId,body),old=existing(v);
  if(old.mode===v.mode)return {revision:revision(),changed:false};
  if(v.mode==='inherit')db.prepare('DELETE FROM '+old.table+' WHERE '+old.column+'=? AND capability=? AND scope=?').run(v.targetKey,v.cap.id,v.scope);
  else db.prepare('INSERT INTO '+old.table+'('+old.column+',capability,scope,mode) VALUES(?,?,?,?) ON CONFLICT('+old.column+',capability,scope) DO UPDATE SET mode=excluded.mode').run(v.targetKey,v.cap.id,v.scope,v.mode);
  const next=body.revision+1;
  db.prepare('UPDATE authorization_state SET revision=? WHERE singleton=1').run(next);
  const event=db.prepare('INSERT INTO authorization_events(revision,actor_id,target_type,target_key,capability,scope,previous_mode,next_mode,reason,restores_event) VALUES(?,?,?,?,?,?,?,?,?,?)').run(next,actorId,v.targetType,String(v.targetKey),v.cap.id,v.scope,old.mode,v.mode,body.reason.trim(),restoreId);
  return {revision:next,changed:true,eventId:Number(event.lastInsertRowid)};
 });
 function restore(actorId,eventId,expectedRevision,reason){
  const e=db.prepare('SELECT * FROM authorization_events WHERE id=?').get(eventId);
  if(!e)fail(404,'Evento non disponibile.');
  const body={targetType:e.target_type,targetKey:e.target_type==='exception'?Number(e.target_key):e.target_key,capability:e.capability,scope:e.scope,mode:e.previous_mode,revision:expectedRevision,reason,restoreId:e.id};
  const v=validate(actorId,body);
  if(existing(v).mode!==e.next_mode)fail(409,'Regola modificata dopo questo evento.');
  return apply(actorId,body,e.id);
 }
 function history(actorId,{before=null,limit=40}={}){
  if(!Number.isSafeInteger(limit)||limit<1||limit>100||before!==null&&!idOf(before))fail(400,'Paginazione non valida.');
  const actor=lookup(db,actorId);
  if(!active(actor)||!privacy(actorId,'administrative'))fail(403,'Storico non autorizzato.');
  if(!db.prepare("SELECT 1 FROM authorization_mandates WHERE actor_id=? AND operation='audit' LIMIT 1").get(actorId))fail(403,'Mandato di consultazione storico assente.');
  // Il filtro del mandato è nella query, prima di LIMIT: non si espongono
  // eventi di perimetri diversi nemmeno per errore di paginazione.
  const rows=db.prepare(`SELECT e.* FROM authorization_events e WHERE (? IS NULL OR e.id<?)
   AND EXISTS(SELECT 1 FROM authorization_mandates m WHERE m.actor_id=? AND m.operation='audit'
   AND m.capability=e.capability AND (m.scope='*' OR m.scope=e.scope))
   ORDER BY e.id DESC LIMIT ?`).all(before,before,actorId,limit+1);
  return {items:rows.slice(0,limit),nextBefore:rows.length>limit?rows[limit-1].id:null};
 }
 return {decide,potentialScopes,revision,impact,panel,apply:(actorId,body)=>apply(actorId,body),restore,history};
}

// Account lifecycle is deliberately separate from grants. Reset never silently
// reactivates a former mandate or an individual exception at the next approval.
// Call these functions inside the same transaction as the account mutation.
export function assertManagerCanBeRemoved(db,userId,privacy){
 const eligible=id=>{
  const u=lookup(db,id);
  return active(u)&&u.role==='admin'&&privacy(id,'administrative')&&Boolean(db.prepare("SELECT 1 FROM authorization_mandates WHERE actor_id=? AND operation IN ('defaults','exceptions') LIMIT 1").get(id));
 };
 if(!eligible(userId))return;
 const held=db.prepare("SELECT operation,capability,scope FROM authorization_mandates WHERE actor_id=? AND operation IN ('defaults','exceptions')").all(userId);
 const candidates=db.prepare("SELECT actor_id FROM authorization_mandates WHERE actor_id<>? AND operation=? AND capability=? AND (scope=? OR scope='*')");
 for(const m of held)if(!candidates.all(userId,m.operation,m.capability,m.scope).some(row=>eligible(row.actor_id)))fail(409,'Non puoi rimuovere l’ultimo gestore legittimo delle autorizzazioni.');
}
export function recordAccountAuthorizationChange(db,actorId,userId,reason,{clearExceptions=false,clearMandates=false}={}){
 const next=db.prepare('SELECT revision FROM authorization_state WHERE singleton=1').get().revision+1;
 const event=db.prepare('INSERT INTO authorization_events(revision,actor_id,target_type,target_key,capability,scope,previous_mode,next_mode,reason) VALUES(?,?,?,?,?,?,?,?,?)');
 if(clearExceptions){
  for(const row of db.prepare('SELECT capability,scope,mode FROM authorization_exceptions WHERE user_id=?').all(userId))
   event.run(next,actorId,'exception',String(userId),row.capability,row.scope,row.mode,'inherit',reason);
  db.prepare('DELETE FROM authorization_exceptions WHERE user_id=?').run(userId);
 }
 if(clearMandates){
  for(const row of db.prepare('SELECT operation,capability,scope FROM authorization_mandates WHERE actor_id=?').all(userId))
   event.run(next,actorId,'mandate:'+row.operation,String(userId),row.capability,row.scope,'allow','inherit',reason);
  db.prepare('DELETE FROM authorization_mandates WHERE actor_id=?').run(userId);
 }
 db.prepare('UPDATE authorization_state SET revision=? WHERE singleton=1').run(next);
 return next;
}
