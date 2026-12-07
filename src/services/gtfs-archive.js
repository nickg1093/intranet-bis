// The bundled feed is the immutable v139 bootstrap. Historical normalized
// feeds are read on demand from a verified disk cache (never all in RAM).
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describeFeed,seedManifest,validateManifest,selectDescriptor,MAX_FEED_BYTES,digest} from './seasonal-gtfs.js';
const seedBody=readFileSync(new URL('../../resources/gtfs/alilaguna.json',import.meta.url));
const seed=JSON.parse(seedBody),initial=seedManifest(seed,seedBody);
let manifest=initial,root=null,revision='bootstrap:'+initial.feeds[0].id;
const cache=new Map();let used=0;
const MAX_CACHE=24*1024*1024,MAX_ENTRIES=3;
function loadFrom(m,dir,id){
 const f=m.feeds.find(x=>x.id===id);if(!f)throw Error('Versione GTFS non archiviata');
 if(f.id===seed.sourceHash&&f.sha256===initial.feeds[0].sha256)return seed;
 const hit=cache.get(f.sha256);if(hit){cache.delete(f.sha256);cache.set(f.sha256,hit);return hit.feed;}
 if(!dir)throw Error('Archivio GTFS non disponibile');
 const raw=readFileSync(resolve(dir,f.path));
 if(raw.length!==f.bytes||raw.length>MAX_FEED_BYTES||digest(raw)!==f.sha256)throw Error('Integrità feed GTFS non confermata');
 const feed=JSON.parse(raw);
 if(JSON.stringify(describeFeed(feed,raw))!==JSON.stringify(f))throw Error('Metadati GTFS discordanti');
 while(cache.size&&(cache.size>=MAX_ENTRIES||used+raw.length>MAX_CACHE)){const key=cache.keys().next().value;used-=cache.get(key).bytes;cache.delete(key);}
 if(raw.length<=MAX_CACHE){cache.set(f.sha256,{feed,bytes:raw.length});used+=raw.length;}
 return feed;
}
export function archiveView(m=manifest,dir=root){
 validateManifest(m);
 return {manifest:m,feed:id=>loadFrom(m,dir,id),select(date){const s=selectDescriptor(m,date);return s?{...s,feed:loadFrom(m,dir,s.feedId)}:null;}};
}
export function installArchive(m,dir,id){
 validateManifest(m);manifest=m;root=dir;revision=id;
}
export function currentArchive(){return archiveView();}
export function dataRevision(){return revision;}
export function bootstrapArchive(){return {manifest:structuredClone(initial),body:seedBody,feed:seed};}
export function archiveCacheStats(){return {entries:cache.size,bytes:used};}
