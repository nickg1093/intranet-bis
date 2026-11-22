/**
 * Implementazione ESM adattata da TPL-Venezia/push.js.
 * Web Push RFC 8291 (aes128gcm), VAPID RFC 8292, senza dipendenze npm.
 * Chiavi VAPID stabili e DIVERSE dall'altra PWA, in variabili Render.
 */
import crypto from 'node:crypto';
const b64u = value => Buffer.from(value).toString('base64url');
const un64 = value => Buffer.from(value, 'base64url');
const HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/, /(^|\.)push\.api\.chrome\.com$/];
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
export function validSub(sub) {
  try {
    const url = new URL(sub.endpoint);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      !url.hash && sub.endpoint.length <= 1200 && HOSTS.some(rx => rx.test(url.hostname)) &&
      typeof sub.keys?.p256dh === 'string' && typeof sub.keys?.auth === 'string' &&
      un64(sub.keys.p256dh).length === 65 && un64(sub.keys.p256dh)[0] === 4 &&
      un64(sub.keys.auth).length >= 16;
  } catch { return false; }
}
export function loadVapid(env = process.env) {
  const pub = env.VAPID_PUBLIC_KEY && un64(env.VAPID_PUBLIC_KEY);
  const priv = env.VAPID_PRIVATE_KEY && un64(env.VAPID_PRIVATE_KEY);
  if (!pub || pub.length !== 65 || pub[0] !== 4 || !priv || priv.length !== 32) return null;
  try {
    const key = crypto.createPrivateKey({ format: 'jwk',
      key: { kty:'EC',crv:'P-256',d:b64u(priv),x:b64u(pub.subarray(1,33)),y:b64u(pub.subarray(33)) } });
    const derived=crypto.createPublicKey(key).export({ format:'jwk' });
    if (!crypto.timingSafeEqual(Buffer.from(derived.x,'base64url'),pub.subarray(1,33)) ||
        !crypto.timingSafeEqual(Buffer.from(derived.y,'base64url'),pub.subarray(33))) return null;
    const subject = [env.PUSH_CONTACT, env.RENDER_EXTERNAL_URL].map(x => String(x || '').trim())
      .map(x => /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(x) ? x.replace(/\/+$/,'')
        : /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) ? x : null).find(Boolean);
    if (!subject) return null;
    return { pub, key, subject };
  } catch { return null; }
}
export function encrypt(payload, sub, { salt=crypto.randomBytes(16), ecdh=null }={}) {
  if (!validSub(sub)) throw Error('Iscrizione non valida');
  const ua=un64(sub.keys.p256dh), auth=un64(sub.keys.auth);
  const as=ecdh || crypto.createECDH('prime256v1'); if(!ecdh)as.generateKeys();
  const asPub=as.getPublicKey(), shared=as.computeSecret(ua);
  const ikm=hmac(hmac(auth,shared),Buffer.concat([Buffer.from('WebPush: info\0'),ua,asPub,Buffer.from([1])]));
  const prk=hmac(salt,ikm);
  const cek=hmac(prk,Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'),Buffer.from([1])])).subarray(0,16);
  const nonce=hmac(prk,Buffer.concat([Buffer.from('Content-Encoding: nonce\0'),Buffer.from([1])])).subarray(0,12);
  const cipher=crypto.createCipheriv('aes-128-gcm',cek,nonce);
  const body=Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload),Buffer.from([2])])),cipher.final(),cipher.getAuthTag()]);
  const head=Buffer.alloc(21);salt.copy(head);head.writeUInt32BE(4096,16);head[20]=65;
  return Buffer.concat([head,asPub,body]);
}
export function vapidAuth(vapid, endpoint) {
  const head=b64u(JSON.stringify({typ:'JWT',alg:'ES256'}));
  const payload=b64u(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+12*3600,sub:vapid.subject}));
  const body=head+'.'+payload;
  const signature=crypto.sign('sha256',Buffer.from(body),{key:vapid.key,dsaEncoding:'ieee-p1363'});
  return 'vapid t='+body+'.'+b64u(signature)+', k='+b64u(vapid.pub);
}
export async function sendWebPush(vapid, sub, message, fetchFn=fetch) {
  if (!vapid || !validSub(sub)) return {status:0};
  const payload=JSON.stringify(message);
  if (Buffer.byteLength(payload)>1800) throw Error('Messaggio push troppo lungo');
  const body=encrypt(payload,sub);
  try {
    const response=await fetchFn(sub.endpoint,{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(9000),
      headers:{'Content-Type':'application/octet-stream','Content-Encoding':'aes128gcm',
        'Content-Length':String(body.length),'TTL':'3600','Urgency':'normal',
        'Authorization':vapidAuth(vapid,sub.endpoint)}});
    return {status:response.status};
  } catch { return {status:0}; }
}
export const configuredVapid=loadVapid();
export const publicPushKey=()=>configuredVapid ? b64u(configuredVapid.pub) : null;
