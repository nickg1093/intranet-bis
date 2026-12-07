// Fleet objects are independent of GTFS/turni, content-addressed and bounded.
import {digest,HASH} from './seasonal-gtfs.js';
import {parseBoatsCsv} from './boats-csv.js';
export const MAX_FLEET_BYTES=1024*1024;
export const MAX_FLEET_MANIFEST_BYTES=32*1024;
export function parseFleetPackage(pkg){
 if(!pkg||pkg.schemaVersion!==1||typeof pkg.csv!=='string'||!pkg.columns||Buffer.byteLength(JSON.stringify(pkg))>MAX_FLEET_BYTES)throw Error('Pacchetto flotta non valido o troppo grande');
 return parseBoatsCsv(pkg.csv,pkg.columns);
}
export function fleetDescriptor(raw){
 const bytes=Buffer.byteLength(raw);if(!bytes||bytes>MAX_FLEET_BYTES)throw Error('Dimensione pacchetto flotta non valida');
 const id=digest(raw);return {id,path:'fleet/'+id+'.json',sha256:id,bytes};
}
export function validateFleetManifest(m){
 if(!m||m.schemaVersion!==1||!m.report||!['valid','error'].includes(m.report.status)||typeof m.report.message!=='string'||m.report.message.length>1000)throw Error('Manifest flotta non valido');
 const d=m.active;
 if(d===null){if(m.report.status==='valid')throw Error('Manifest flotta senza pacchetto');}
 else if(!d||!HASH.test(d.id||'')||d.path!=='fleet/'+d.id+'.json'||d.sha256!==d.id||!Number.isSafeInteger(d.bytes)||d.bytes<1||d.bytes>MAX_FLEET_BYTES)throw Error('Riferimento flotta non valido');
 return m;
}
export function verifyFleetObject(d,raw){
 if(raw.length!==d.bytes||digest(raw)!==d.sha256)throw Error('Integrità pacchetto flotta non confermata');
 return parseFleetPackage(JSON.parse(raw));
}
