// Prima degli import statici dei test: nessun accesso all'archivio personale.
import os from 'node:os';
import path from 'node:path';
process.env.NODE_ENV='test';
process.env.GITHUB_TOKEN='';
process.env.GITHUB_DATA_REPO='';
process.env.DB_PATH=path.join(os.tmpdir(),`intranet-test-${process.pid}.sqlite`);
