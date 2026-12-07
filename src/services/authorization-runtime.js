import db from '../config/database.js';
import {initializeAuthorization,createAuthorization} from './authorization-policy.js';
import {hasPrivacyConsent,requirePrivacy} from './privacy.js';
import {BY_ID} from './authorization-catalog.js';
import {swapConsent} from './shift-swaps-privacy.service.js';

// Integrazione di sviluppo: solo adattatori con vincoli realmente verificati.
// Gli altri restano fuori dal resolver finché tutte le proiezioni sono migrate.
initializeAuthorization(db);
export const authorization=createAuthorization(db,{
 privacy:(id,purpose)=>purpose==='swap'?swapConsent(id).choice==='accept':hasPrivacyConsent(id,purpose),
 guard:({capability,scope,context,user})=>{
  if(capability.id==='swaps.edit_offer')return ['captain','sailor'].includes(user.professional_role)?[]:['Qualifica non aderente al Cambio turno.'];
  if(['weather','mose','ordinances','tide','assignments','favorites','calendar'].includes(capability.adapter))return [];
  if(capability.adapter==='documents')return scope==='*'||context.document?.id===scope?[]:['Documento non verificato.'];
  if(['discussion','fleet'].includes(capability.adapter))return capability.scope!=='boat'||scope==='*'||db.prepare('SELECT 1 FROM boats WHERE id=?').get(Number(scope))?[]:['Imbarcazione non disponibile.'];
  return ['Adattatore del dato non verificato.'];
 }
});
export function requireCapability(key){
 return (req,res,next)=>{
  if(!req.user)return res.status(401).json({error:'Autenticazione richiesta.'});
  const result=authorization.decide(req.user.id,key);
  res.set('Cache-Control','private, no-store');res.set('X-Authorization-Revision',String(result.revision));
  // Il vincolo privacy mantiene il contratto HTTP già utilizzato dalla PWA.
  const purpose=BY_ID.get(key)?.privacy;
  if(purpose&&!hasPrivacyConsent(req.user.id,purpose))return requirePrivacy(purpose)(req,res,next);
  if(!result.effective)return res.status(403).json({error:'Operazione non autorizzata.',code:'CAPABILITY_DENIED'});
  next();
 };
}
