import {readFileSync} from 'node:fs';
import {convertZip} from '../src/services/gtfs-normalize.js';
const feed=convertZip(readFileSync(process.argv[2]));
console.log(JSON.stringify({source:'https://files.mobilitydatabase.org/mdb-891/mdb-891-202605080138/mdb-891-202605080138.zip',hash:feed.sourceHash,version:feed.feedInfo.version,from:feed.feedInfo.startDate,through:feed.feedInfo.endDate,routes:Object.values(feed.routes).map(r=>r.longName),trips:Object.keys(feed.trips).length},null,2));
