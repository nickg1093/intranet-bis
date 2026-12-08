import {randomBytes,randomInt,createHash,timingSafeEqual} from 'node:crypto';
const digest=value=>createHash('sha256').update(value).digest('hex');
const nowISO=now=>new Date(now).toISOString();
const validRef=ref=>typeof ref==='string'&&/^[a-f0-9]{24}$/i.test(ref);
const fault=(message,status=400)=>Object.assign(Error(message),{status});
export function createOtpReference(db,otpId){
 const reference=randomBytes(12).toString('hex').toUpperCase();
 db.prepare('INSERT INTO assisted_otp_requests(otp_id,reference_hash) VALUES(?,?)').run(otpId,digest(reference));
 return reference;
}
function find(db,reference,now){
 if(!validRef(reference))throw fault('Riferimento non valido.');
 const row=db.prepare("SELECT o.*,r.reference_hash,r.issued_at,r.attempts FROM assisted_otp_requests r JOIN otps o ON o.id=r.otp_id WHERE r.reference_hash=? AND julianday(o.expires_at)>julianday(?)").get(digest(reference.toUpperCase()),nowISO(now));
 if(!row||row.issued_at||row.attempts>=5)throw fault('Richiesta non disponibile, già utilizzata o scaduta. Chiedere al collega di ripetere la richiesta.',404);
 return row;
}
function identity(db,row){
 if(row.type==='REGISTER'){
  const p=JSON.parse(row.payload);
  return {matricola:p.matricola,nome:p.nome,cognome:p.cognome,email:row.email,type:row.type};
 }
 if(row.type!=='UPDATE_SECURITY')throw fault('Operazione non prevista.');
 const u=db.prepare('SELECT id,matricola,nome,cognome,email FROM users WHERE email=? AND active=1 AND verified=1 AND approved_at IS NOT NULL').get(row.email);
 if(!u)throw fault('Account non disponibile.',404);
 return {...u,type:row.type};
}
export function inspectAssistedOtp(db,reference,now=Date.now()){
 const row=find(db,reference,now);
 return {...identity(db,row),expires_at:row.expires_at};
}
export function issueAssistedOtp(db,actor,reference,confirmed,now=Date.now(),registrationId=null){
 if(confirmed!==true)throw fault('Confermare la verifica di persona o tramite un recapito già conosciuto.');
 return db.transaction(()=>{
  const admin=db.prepare("SELECT id FROM users WHERE id=? AND active=1 AND verified=1 AND approved_at IS NOT NULL AND role='admin'").get(actor);
  if(!admin)throw fault('Operazione riservata agli amministratori.',403);
  const row=find(db,reference,now),person=identity(db,row);
  if(registrationId!==null&&(row.type!=='REGISTER'||!db.prepare('SELECT id FROM registration_attempts WHERE id=? AND otp_id=?').get(registrationId,row.id)))throw fault('Il riferimento non corrisponde alla richiesta selezionata.',409);
  if(person.id===actor)throw fault('La verifica del proprio account richiede un altro amministratore.',403);
  let code;do{code=randomInt(100000,1000000).toString();}while(code===row.code);
  const at=nowISO(now),expires=nowISO(now+10*60000);
  db.prepare('UPDATE otps SET code=?,expires_at=? WHERE id=?').run(code,expires,row.id);
  db.prepare('UPDATE assisted_otp_requests SET issued_at=?,attempts=0 WHERE otp_id=?').run(at,row.id);
  db.prepare('INSERT INTO assisted_otp_audit(actor_id,purpose,target_matricola,reference_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)').run(actor,row.type,person.matricola,row.reference_hash,at,expires);
  return {code,expires_at:expires};
 })();
}
// Applies the five-attempt bound to new requests, including normal email OTPs.
// Legacy in-flight OTPs remain valid until their original expiry.
export function checkOtp(db,email,type,code,now=Date.now()){
 const row=db.prepare("SELECT o.*,r.attempts FROM otps o LEFT JOIN assisted_otp_requests r ON r.otp_id=o.id WHERE o.email=? AND o.type=? ORDER BY o.id DESC LIMIT 1").get(email,type);
 if(!row||!/^\d{6}$/.test(row.code)||!Number.isFinite(Date.parse(row.expires_at))||Date.parse(row.expires_at)<=now||(row.attempts!=null&&row.attempts>=5))return null;
 const supplied=typeof code==='string'&&/^\d{6}$/.test(code)?code:'------';
 if(!timingSafeEqual(Buffer.from(row.code),Buffer.from(supplied))){
  db.prepare('UPDATE assisted_otp_requests SET attempts=attempts+1 WHERE otp_id=?').run(row.id);
  return null;
 }
 return row;
}

/** Called in the same transaction that consumes the OTP. No secret is retained. */
export function completeAssistedOtp(db,otpId,now=Date.now()){
 db.prepare("UPDATE assisted_otp_audit SET completed_at=? WHERE completed_at IS NULL AND reference_hash=(SELECT reference_hash FROM assisted_otp_requests WHERE otp_id=? AND issued_at IS NOT NULL)").run(nowISO(now),otpId);
}
export function assistedOtpHistory(db){
 return db.prepare("SELECT a.id,a.purpose,a.target_matricola,a.created_at,a.expires_at,a.completed_at,COALESCE(u.matricola,'ID '||a.actor_id) AS actor FROM assisted_otp_audit a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 20").all();
}
