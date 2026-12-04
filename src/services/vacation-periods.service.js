import { readFileSync } from 'node:fs';
import { validDate } from './shift-math.js';
const official=new URL('../../resources/vacation-periods.json',import.meta.url);
const fixture=new URL('../../tests/fixtures/swap-vacation-periods.json',import.meta.url);
let cache,testCache;
export function validateVacationCatalog(data){
 if(!Array.isArray(data)||data.length>500)throw Error('Catalogo periodi ferie non valido.');
 const seen=new Set();
 return data.map(p=>{
  if(!p||typeof p.id!=='string'||!/^[A-Za-z0-9_-]{1,48}$/.test(p.id)||seen.has(p.id)||typeof p.label!=='string'||!p.label.trim()||p.label.length>120||typeof p.campaign!=='string'||!/^[A-Za-z0-9_-]{1,48}$/.test(p.campaign)||!validDate(p.from)||!validDate(p.to)||p.to<=p.from||typeof p.source!=='string'||!p.source.trim()||p.source.length>240)throw Error('Periodo ferie non valido o duplicato.');
  if((Date.parse(p.to)-Date.parse(p.from))/86400000>=366)throw Error('Periodo ferie superiore all’orizzonte di un anno.');
  if(p.source==='SOLO TEST – NON AZIENDALE'&&!(process.env.NODE_ENV==='test'&&process.env.SWAP_TEST_VACATION_PERIODS==='1'))throw Error('Prospetto di prova non ammesso nel catalogo reale.');
  seen.add(p.id);return Object.freeze({id:p.id,label:p.label.trim(),campaign:p.campaign,from:p.from,to:p.to,source:p.source.trim()});
 });
}
export function readOfficialVacationCatalog(){return validateVacationCatalog(JSON.parse(readFileSync(official,'utf8')));}
export function vacationCatalog(){
 const test=process.env.NODE_ENV==='test'&&process.env.SWAP_TEST_VACATION_PERIODS==='1';
 if(test)return testCache??=Object.freeze(validateVacationCatalog(JSON.parse(readFileSync(fixture,'utf8'))));
 if(!cache){try{cache=Object.freeze(readOfficialVacationCatalog());}catch(e){console.error('Catalogo periodi ferie non disponibile:',e.message);cache=Object.freeze([]);}}
 return cache;
}
export function vacationPeriod(id){return vacationCatalog().find(p=>p.id===id)||null;}
