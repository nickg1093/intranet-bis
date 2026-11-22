// Eseguire soltanto sul proprio computer: NON incollare mai chiavi private in GitHub.
import {generateKeyPairSync} from 'node:crypto';
const b64=v=>Buffer.from(v).toString('base64url');
const un64=v=>Buffer.from(v,'base64url');
const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const jwk=privateKey.export({format:'jwk'});
const pub=Buffer.concat([Buffer.from([4]),un64(jwk.x),un64(jwk.y)]);
process.stdout.write('VAPID_PUBLIC_KEY='+b64(pub)+'\n');
process.stdout.write('VAPID_PRIVATE_KEY='+jwk.d+'\n');
process.stdout.write('\nConserva la chiave privata solo nelle variabili riservate di Render.\n');
