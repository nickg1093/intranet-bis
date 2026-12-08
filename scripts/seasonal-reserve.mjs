import {appendFileSync} from 'node:fs';
import {readScheduledRuns,reserveNeeded,SEASONAL_WORKFLOW} from '../src/services/continuity-policy.js';
let skip=false;
try{
 const now=Date.now();
 const runs=await readScheduledRuns(SEASONAL_WORKFLOW,{token:process.env.GH_TOKEN,now});
 skip=!reserveNeeded(runs,now,process.env.GITHUB_RUN_ID);
}catch{console.warn('::warning::Storico non verificabile: eseguo la riserva senza saltarla.');}
appendFileSync(process.env.GITHUB_OUTPUT,'skip='+skip+'\n');
appendFileSync(process.env.GITHUB_STEP_SUMMARY,skip?'Riserva non necessaria: esecuzione programmata già riuscita.\n':'Riserva attiva: nessun successo programmato confermato.\n');
