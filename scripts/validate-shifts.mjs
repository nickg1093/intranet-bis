// Read-only validation against the actual archive (or the immutable bootstrap).
import {pathToFileURL,fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync,existsSync} from 'node:fs';
import {readCatalogFiles,validateCatalogPackage,coveredByCatalog} from '../src/services/catalog-package.js';
import {archiveView,bootstrapArchive} from '../src/services/gtfs-archive.js';
import {parseAllowanceRules} from '../src/services/allowance-package.js';
import {readOfficialVacationCatalog} from '../src/services/vacation-periods.service.js';
export {coveredByCatalog};
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const dir=process.env.ALI_SEASONAL_ARCHIVE;
  const manifest=dir&&existsSync(resolve(dir,'manifest.json'))?JSON.parse(readFileSync(resolve(dir,'manifest.json'),'utf8')):bootstrapArchive().manifest;
  const previous=manifest.csv&&dir?JSON.parse(readFileSync(resolve(dir,manifest.csv.path),'utf8')):null;
  const files=readCatalogFiles(fileURLToPath(new URL('../resources/',import.meta.url)));
  const allowances=parseAllowanceRules(files['shift-allowances.csv']);
  const result=validateCatalogPackage(files,archiveView(manifest,dir),previous);
  console.log('Periodi ferie aziendali: '+readOfficialVacationCatalog().length);
  for(const x of result.issues)console[x.status==='error'?'error':'log'](x.status.toUpperCase()+': '+x.file+' '+x.from+'–'+x.through+' — '+x.reason+'. '+x.fix);
  console.log('Controllo CSV: '+result.parsed.catalog.length+' turni, '+result.parsed.links.length+' tratti GTFS, '+allowances.length+' regole indennità. Errori: '+result.errors.length+'; in attesa: '+result.waiting.length+'.');
  if(result.errors.length)process.exitCode=1;
 }catch(error){console.error('ERRORE: '+error.message);process.exitCode=1;}
}
