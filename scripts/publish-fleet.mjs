// Publishes only validated source data; never opens the personal database.
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readBoatsFiles} from '../src/services/boats-csv.js';
import {parseFleetPackage,fleetDescriptor,validateFleetManifest,verifyFleetObject} from '../src/services/fleet-package.js';
export async function planFleet({root,readPackage}){
 mkdirSync(root,{recursive:true});
 const target=resolve(root,'fleet-manifest.json');
 const previous=existsSync(target)?readFileSync(target,'utf8'):null;
 const m=previous?validateFleetManifest(JSON.parse(previous)):{schemaVersion:1,active:null,report:{status:'error',message:'Flotta non ancora pubblicata'}};
 if(m.active)verifyFleetObject(m.active,readFileSync(resolve(root,m.active.path)));
 let count=0;
 try{
  const pkg=await readPackage();count=parseFleetPackage(pkg).length;
  const raw=Buffer.from(JSON.stringify(pkg)),d=fleetDescriptor(raw),path=resolve(root,d.path);
  if(existsSync(path))verifyFleetObject(d,readFileSync(path));
  else{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,raw,{flag:'wx'});}
  m.active=d;m.report={status:'valid',message:''};
 }catch(e){m.report={status:'error',message:String(e.message||e).slice(0,1000)};}
 validateFleetManifest(m);
 const body=JSON.stringify(m,null,2)+'\n',changed=body!==previous;
 if(changed){writeFileSync(target+'.tmp',body);renameSync(target+'.tmp',target);}
 return {manifest:m,changed,count};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=process.argv[2];if(!root)throw Error('Cartella archivio richiesta');
 const result=await planFleet({root,readPackage:()=>readBoatsFiles(fileURLToPath(new URL('../resources/boats.csv',import.meta.url)))});
 const report='Flotta: '+result.manifest.report.status+' · '+result.count+' imbarcazioni · pacchetto '+(result.manifest.active?.id||'nessuno')+(result.manifest.report.message?' · '+result.manifest.report.message:'');
 console.log(report);
 if(process.env.GITHUB_STEP_SUMMARY)writeFileSync(process.env.GITHUB_STEP_SUMMARY,'\n'+report+'\n',{flag:'a'});
 if(process.env.FLEET_RESULT)writeFileSync(process.env.FLEET_RESULT,JSON.stringify({error:result.manifest.report.status==='error'}));
}
