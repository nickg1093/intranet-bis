import {BY_ID,RULES,RULE_BY_ID,ruleFor,baseline} from './authorization-catalog.js';
const fail=(status,message)=>{throw Object.assign(Error(message),{status,code:'AUTHORIZATION_POLICY'});};
const lookup=(db,id)=>db.prepare('SELECT id,professional_role,role,active,verified,approved_at FROM users WHERE id=?').get(id);
const active=u=>u?.active===1&&u.verified===1&&!!u.approved_at;
export function initializeAuthorization(db){
 // Additive migration: preserve every existing table and event. Old defaults,
 // granular exceptions and mandates are never consulted by the reduced panel.
 db.exec(`CREATE TABLE IF NOT EXISTS authorization_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),catalog_version INTEGER NOT NULL,revision INTEGER NOT NULL CHECK(revision>=0));
 INSERT OR IGNORE INTO authorization_state VALUES(1,1,0);
 CREATE TABLE IF NOT EXISTS authorization_exceptions(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,capability TEXT NOT NULL,scope TEXT NOT NULL,mode TEXT NOT NULL CHECK(mode IN ('allow','deny')),PRIMARY KEY(user_id,capability,scope));
 CREATE TABLE IF NOT EXISTS authorization_events(id INTEGER PRIMARY KEY AUTOINCREMENT,revision INTEGER NOT NULL,actor_id INTEGER NOT NULL,target_type TEXT NOT NULL,target_key TEXT NOT NULL,capability TEXT NOT NULL,scope TEXT NOT NULL,previous_mode TEXT NOT NULL,next_mode TEXT NOT NULL,reason TEXT NOT NULL,restores_event INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE INDEX IF NOT EXISTS idx_authorization_events_target ON authorization_events(target_type,target_key,id);`);
}
export function createAuthorization(db,{privacy=()=>false,guard=()=>[]}={}){
 const revision=()=>db.prepare('SELECT revision FROM authorization_state WHERE singleton=1').get().revision;
 const mode=(id,key)=>db.prepare("SELECT mode FROM authorization_exceptions WHERE user_id=? AND capability=? AND scope='*'").get(id,key)?.mode||'inherit';
 function decide(id,key,scope='*',context={},override=null,ignorePrivacy=false){
  const u=lookup(db,id),action=RULE_BY_ID.get(key)||BY_ID.get(key),rule=ruleFor(key);
  if(!active(u)||!action)return {effective:false,requested:false,origin:'Account o azione non disponibile',mode:'inherit',reasons:[],revision:revision()};
  const m=rule?(override?.capability===rule.id&&override.targetKey===id?override.mode:mode(id,rule.id)):'inherit';
  const base=rule?.baseline||action.baseline;
  const requested=m==='inherit'?baseline(u.professional_role+':'+u.role,{baseline:base}):m==='allow';
  const origin=m==='inherit'?(base==='admin'?'Regola del ruolo':base==='discussionAdmin'?'Regola del ruolo e della qualifica':'Regola della qualifica'):'Eccezione individuale';
  const reasons=[];
  if(requested&&!ignorePrivacy&&action.privacy&&!privacy(id,action.privacy))reasons.push('Consenso o presa visione richiesti.');
  if(requested&&!action.integrated)reasons.push('Azione non disponibile.');
  if(requested&&!RULE_BY_ID.has(key))reasons.push(...guard({user:u,capability:action,scope,context}));
  const dependencies=rule?.id==='discussion.management'?['discussion.access',...action.requires]:key==='discussion.verify_watermark'?['discussion.access',...action.requires]:action.requires;
  for(const dep of new Set(dependencies))if(!decide(id,dep,scope,context,override,ignorePrivacy).effective)reasons.push('Richiede '+(RULE_BY_ID.get(dep)||BY_ID.get(dep))?.label+'.');
  return {effective:requested&&!reasons.length,requested,origin,mode:m,reasons,revision:revision()};
 }
 const potentialScopes=(id,key,{ignorePrivacy=false}={})=>decide(id,key,'*',{},null,ignorePrivacy).effective?['*']:[];
 function admin(id){const u=lookup(db,id);if(!active(u)||u.role!=='admin'||!privacy(id,'administrative'))fail(403,'Gestione permessi non autorizzata.');}
 function target(id){const u=lookup(db,id);if(!Number.isSafeInteger(id)||!active(u))fail(404,'Account non disponibile.');return u;}
 function validate(actor,body){
  admin(actor);
  if(body?.targetType!=='exception'||!RULE_BY_ID.has(body.capability)||(body.scope??'*')!=='*'||!['inherit','allow','deny'].includes(body.mode))fail(400,'Eccezione non prevista.');
  target(body.targetKey);
  if(actor===body.targetKey)fail(403,'La modifica dei propri permessi richiede un altro amministratore.');
  if(body.revision!==revision())fail(409,'Le regole sono cambiate. Rileggi il riepilogo.');
  return RULE_BY_ID.get(body.capability);
 }
 function panel(actor,{targetType,targetKey}){
  admin(actor);if(targetType!=='exception')fail(400,'Sono previste soltanto eccezioni individuali.');target(targetKey);
  return {targetKey,targetType,revision:revision(),entries:RULES.map(r=>({...r,mode:mode(targetKey,r.id),editable:actor!==targetKey,decision:decide(targetKey,r.id),ready:true})),canAudit:true};
 }
 function impact(actor,body){
  const r=validate(actor,body),before=decide(body.targetKey,r.id),after=decide(body.targetKey,r.id,'*',{},body);
  const statement=after.effective?'Questo utente potrà '+r.effect+'.':after.requested?'Il permesso sarà consentito, ma restano necessari i consensi e i vincoli previsti.':'Questo utente non potrà '+r.effect+'.';
  return {before,after,previous:before.mode,next:body.mode,statement:statement+' Le altre regole restano invariate.',revision:revision()};
 }
 const apply=db.transaction((actor,body)=>{
  const r=validate(actor,body),old=mode(body.targetKey,r.id);
  if(old===body.mode)return {revision:revision(),changed:false};
  if(body.mode==='inherit')db.prepare("DELETE FROM authorization_exceptions WHERE user_id=? AND capability=? AND scope='*'").run(body.targetKey,r.id);
  else db.prepare("INSERT INTO authorization_exceptions VALUES(?,?,'*',?) ON CONFLICT(user_id,capability,scope) DO UPDATE SET mode=excluded.mode").run(body.targetKey,r.id,body.mode);
  const next=revision()+1;
  db.prepare('UPDATE authorization_state SET revision=? WHERE singleton=1').run(next);
  const event=db.prepare("INSERT INTO authorization_events(revision,actor_id,target_type,target_key,capability,scope,previous_mode,next_mode,reason) VALUES(?,?,'exception',?,?,'*',?,?,?)").run(next,actor,String(body.targetKey),r.id,old,body.mode,typeof body.reason==='string'&&body.reason.trim()?body.reason.trim().slice(0,500):'Modifica permesso individuale');
  return {revision:next,changed:true,eventId:Number(event.lastInsertRowid)};
 });
 function history(actor,{targetKey,before=null}){
  admin(actor);target(targetKey);
  if(before!==null&&(!Number.isSafeInteger(before)||before<1))fail(400,'Pagina non valida.');
  const rows=db.prepare("SELECT * FROM authorization_events WHERE target_type='exception' AND target_key=? AND (? IS NULL OR id<?) ORDER BY id DESC LIMIT 41").all(String(targetKey),before,before);
  return {items:rows.slice(0,40),nextBefore:rows.length>40?rows[39].id:null};
 }
 return {decide,potentialScopes,revision,panel,impact,apply,history};
}
export function recordAccountAuthorizationChange(db,actorId,userId,reason,{clearExceptions=false}={}){
 const next=db.prepare('SELECT revision FROM authorization_state WHERE singleton=1').get().revision+1;
 if(clearExceptions){
  const event=db.prepare("INSERT INTO authorization_events(revision,actor_id,target_type,target_key,capability,scope,previous_mode,next_mode,reason) VALUES(?,?,'exception',?,?,?,?, 'inherit',?)");
  for(const row of db.prepare('SELECT capability,scope,mode FROM authorization_exceptions WHERE user_id=?').all(userId))event.run(next,actorId,String(userId),row.capability,row.scope,row.mode,reason);
  db.prepare('DELETE FROM authorization_exceptions WHERE user_id=?').run(userId);
 }
 db.prepare('UPDATE authorization_state SET revision=? WHERE singleton=1').run(next);
}
