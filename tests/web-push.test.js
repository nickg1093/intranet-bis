import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { validSub, loadVapid, encrypt, vapidAuth, sendWebPush } from '../src/services/web-push.service.js';
const b64u=v=>Buffer.from(v).toString('base64url');
const un64=v=>Buffer.from(v,'base64url');
const hmac=(k,d)=>crypto.createHmac('sha256',k).update(d).digest();
function keys(){
  const {privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const jwk=privateKey.export({format:'jwk'});
  return { VAPID_PUBLIC_KEY:b64u(Buffer.concat([Buffer.from([4]),un64(jwk.x),un64(jwk.y)])),
    VAPID_PRIVATE_KEY:jwk.d,PUSH_CONTACT:'mailto:test@esempio.it'};
}
test('iscrizioni solo ai provider noti via HTTPS, senza redirect',async()=>{
  const ecdh=crypto.createECDH('prime256v1');ecdh.generateKeys();
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/abc',
    keys:{p256dh:b64u(ecdh.getPublicKey()),auth:b64u(crypto.randomBytes(16))}};
  assert.equal(validSub(sub),true);
  assert.equal(validSub({...sub,endpoint:'https://web.push.apple.com/abc'}),true);
  assert.equal(validSub({...sub,endpoint:'https://127.0.0.1/abc'}),false);
  assert.equal(validSub({...sub,endpoint:'https://fcm.googleapis.com.evil.test/send'}),false);
  assert.equal(validSub({...sub,endpoint:'http://fcm.googleapis.com/x'}),false);
  const vapid=loadVapid(keys());
  let called=0;
  const status=await sendWebPush(vapid,sub,{body:'Test'},async(_url,options)=>{
    called++;assert.equal(options.redirect,'error');assert.equal(options.headers['Content-Encoding'],'aes128gcm');
    return {status:201};
  });
  assert.deepEqual(status,{status:201});assert.equal(called,1);
  await sendWebPush(vapid,{...sub,endpoint:'https://attacker.invalid/x'},{body:'Test'},async()=>{called++;});
  assert.equal(called,1);
});
test('chiavi VAPID fisse, firma ES256 verificabile e configurazione esplicita',()=>{
  assert.equal(loadVapid({}),null);
  assert.equal(loadVapid({VAPID_PUBLIC_KEY:'x',VAPID_PRIVATE_KEY:'y'}),null);
  const vapid=loadVapid(keys());
  assert.ok(vapid);
  const authorization=vapidAuth(vapid,'https://fcm.googleapis.com/fcm/send/abc');
  const [,jwt,rawPub]=/^vapid t=([^,]+), k=(.*)$/.exec(authorization);
  const [a,b,signature]=jwt.split('.');
  assert.equal(JSON.parse(un64(b).toString()).aud,'https://fcm.googleapis.com');
  assert.equal(rawPub,b64u(vapid.pub));
  const pub=crypto.createPublicKey(vapid.key);
  assert.equal(crypto.verify('sha256',Buffer.from(a+'.'+b),{key:pub,dsaEncoding:'ieee-p1363'},un64(signature)),true);
});
test('payload Web Push si decifra soltanto con chiave del destinatario',()=>{
  const ua=crypto.createECDH('prime256v1');ua.generateKeys();
  const auth=crypto.randomBytes(16);
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/test',
    keys:{p256dh:b64u(ua.getPublicKey()),auth:b64u(auth)}};
  const original=JSON.stringify({title:'Intranet Navigazione',body:'Nuova notifica'});
  const packet=encrypt(original,sub);
  const salt=packet.subarray(0,16),rs=packet.readUInt32BE(16),idLen=packet[20];
  assert.equal(rs,4096);assert.equal(idLen,65);
  const asPub=packet.subarray(21,21+idLen),body=packet.subarray(21+idLen);
  const ikm=hmac(hmac(auth,ua.computeSecret(asPub)),
    Buffer.concat([Buffer.from('WebPush: info\0'),ua.getPublicKey(),asPub,Buffer.from([1])]));
  const prk=hmac(salt,ikm);
  const cek=hmac(prk,Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'),Buffer.from([1])])).subarray(0,16);
  const nonce=hmac(prk,Buffer.concat([Buffer.from('Content-Encoding: nonce\0'),Buffer.from([1])])).subarray(0,12);
  const decipher=crypto.createDecipheriv('aes-128-gcm',cek,nonce);
  decipher.setAuthTag(body.subarray(-16));
  const plain=Buffer.concat([decipher.update(body.subarray(0,-16)),decipher.final()]);
  assert.equal(plain.at(-1),2);
  assert.equal(plain.subarray(0,-1).toString(),original);
});
