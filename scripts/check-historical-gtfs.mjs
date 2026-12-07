import {readFileSync} from 'node:fs';
import {convertZip} from '../src/services/gtfs-normalize.js';
const feed=convertZip(readFileSync(process.argv[2]));
console.log(JSON.stringify({source:'https://files.mobilitydatabase.org/mdb-891/mdb-891-202605080138/mdb-891-202605080138.zip',hash:feed.sourceHash,version:feed.feedInfo.version,from:feed.feedInfo.startDate,through:feed.feedInfo.endDate,routes:Object.values(feed.routes).map(r=>r.longName),trips:Object.keys(feed.trips).length},null,2));

import assert from 'node:assert/strict';
import {bootstrapArchive} from '../src/services/gtfs-archive.js';
import {describeFeed,addFeed,selectDescriptor} from '../src/services/seasonal-gtfs.js';
const winter=bootstrapArchive(),historical=addFeed(winter.manifest,describeFeed(feed,JSON.stringify(feed)));
assert.equal(selectDescriptor(historical,'2026-08-01').feedId,feed.sourceHash);
assert.equal(selectDescriptor(historical,'2026-11-15').feedId,winter.feed.sourceHash);
assert.equal(Object.keys(feed.routes).length,3);assert.equal(Object.keys(winter.feed.routes).length,2);
console.log('Confronto storico reale: estate selezionata ad agosto, inverno a novembre; sovrapposizione conservata e segnalata.');
