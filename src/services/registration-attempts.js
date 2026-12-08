// Metadata only: credentials and codes remain exclusively in the short-lived OTP table.
import {createHash,randomInt} from 'node:crypto';
const stamp=now=>new Date(now).toISOString();
const digest=s=>createHash('sha256').update(s.toUpperCase()).digest('hex');
const validRef=s=>typeof s==='string'&&/^[a-f0-9]{24}$/i.test(s);
const fault=(message,status=400)=>Object.assign(Error(message),{status});
const validEmail=s=>typeof s==='string'&&s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
export function recordRegistration(db,otpId,person,now=Date.now()){
 db.prepare('DELETE FROM registration_attempts WHERE email=? COLLATE NOCASE').run(person.email);
 db.prepare("INSERT INTO registration_attempts(otp_id,matricola,nome,cognome,email,created_at,last_send_at,delivery) VALUES(?,?,?,?,?,?,?,'pending')").run(otpId,person.matricola,person.nome,person.cognome,person.email,stamp(now),stamp(now));
}
export function recordDelivery(db,otpId,code,delivered){
 db.prepare("UPDATE registration_attempts SET delivery=? WHERE otp_id=? AND EXISTS(SELECT 1 FROM otps WHERE id=? AND code=?)").run(delivered?'accepted':'unconfirmed',otpId,otpId,code);
}
export function listRegistrations(db,now=Date.now()){
 return db.prepare("SELECT a.id,a.matricola,a.nome,a.cognome,a.email,a.created_at,a.delivery,o.expires_at,r.issued_at,CASE WHEN o.id IS NOT NULL AND julianday(o.expires_at)>julianday(?) AND COALESCE(r.attempts,0)<5 AND r.issued_at IS NULL THEN 1 ELSE 0 END AS usable FROM registration_attempts a LEFT JOIN otps o ON o.id=a.otp_id LEFT JOIN assisted_otp_requests r ON r.otp_id=o.id WHERE julianday(a.created_at)>julianday(?)-7 ORDER BY a.created_at DESC,a.id DESC").all(stamp(now),stamp(now));
}
export function registrationEmailForReference(db,reference,now=Date.now()){
 if(!validRef(reference))return null;
 return db.prepare("SELECT o.email FROM assisted_otp_requests r JOIN otps o ON o.id=r.otp_id WHERE r.reference_hash=? AND o.type='REGISTER' AND julianday(o.expires_at)>julianday(?)").get(digest(reference),stamp(now))?.email||null;
}
export function reviseRegistration(db,id,{reference,email,confirmed},now=Date.now()){
 if(confirmed!==true||!validRef(reference))throw fault('Verifica direttamente il collega e inserisci il riferimento della sua richiesta.');
 return db.transaction(()=>{
  const a=db.prepare("SELECT a.*,o.code,o.payload,o.expires_at,r.reference_hash,r.issued_at,r.attempts FROM registration_attempts a JOIN otps o ON o.id=a.otp_id JOIN assisted_otp_requests r ON r.otp_id=o.id WHERE a.id=? AND o.type='REGISTER' AND julianday(o.expires_at)>julianday(?)").get(id,stamp(now));
  if(!a||a.reference_hash!==digest(reference)||a.issued_at||a.attempts>=5)throw fault('Richiesta scaduta, sostituita o non corrispondente. Chiedi una nuova registrazione.',409);
  const target=typeof email==='string'?email.trim().toLowerCase():a.email;
  if(!validEmail(target))throw fault('Indirizzo email non valido.');
  if(target===a.email&&now-Date.parse(a.last_send_at)<60000)throw fault('Attendi almeno un minuto prima di reinviare il codice.',429);
  const existing=db.prepare('SELECT id,matricola,email,active FROM users WHERE email=? COLLATE NOCASE OR matricola=? COLLATE NOCASE').all(target,a.matricola);
  if(existing.some(u=>u.active!==0||u.matricola.toUpperCase()!==a.matricola||u.email.toLowerCase()!==target))throw fault('Matricola o indirizzo già associati a un account.',409);
  if(db.prepare("SELECT id FROM otps WHERE type='REGISTER' AND email=? COLLATE NOCASE AND id<>?").get(target,a.otp_id))throw fault('Esiste già una richiesta per questo indirizzo.',409);
  if(db.prepare("SELECT id FROM registration_attempts WHERE email=? COLLATE NOCASE AND id<>?").get(target,id))throw fault('Esiste già un tentativo per questo indirizzo. Verifica prima le richieste.',409);
  let code;do{code=randomInt(100000,1000000).toString();}while(code===a.code);
  const payload=JSON.parse(a.payload);payload.email=target;
  db.prepare('UPDATE otps SET email=?,code=?,payload=? WHERE id=?').run(target,code,JSON.stringify(payload),a.otp_id);
  db.prepare("UPDATE registration_attempts SET email=?,last_send_at=?,delivery='pending' WHERE id=?").run(target,stamp(now),id);
  return {otpId:a.otp_id,email:target,code,expires_at:a.expires_at};
 })();
}
export function deleteRegistration(db,id){
 return db.transaction(()=>{
  const row=db.prepare('SELECT id,otp_id FROM registration_attempts WHERE id=?').get(id);
  if(!row)throw fault('Richiesta non disponibile.',404);
  if(row.otp_id!=null)db.prepare("DELETE FROM otps WHERE id=? AND type='REGISTER'").run(row.otp_id);
  db.prepare('DELETE FROM registration_attempts WHERE id=?').run(id);
  return true;
 })();
}
export function finishRegistration(db,matricola){
 const rows=db.prepare('SELECT otp_id FROM registration_attempts WHERE matricola=? COLLATE NOCASE AND otp_id IS NOT NULL').all(matricola);
 for(const row of rows)db.prepare("DELETE FROM otps WHERE id=? AND type='REGISTER'").run(row.otp_id);
 db.prepare('DELETE FROM registration_attempts WHERE matricola=? COLLATE NOCASE').run(matricola);
}
