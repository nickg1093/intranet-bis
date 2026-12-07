import {authorization} from './authorization-runtime.js';
import {hasPrivacyConsent} from './privacy.js';
const key=action=>'documents.'+action;
const deny=(status=403)=>{throw Object.assign(Error(status===404?'Documento non disponibile.':'Operazione non autorizzata.'),{documentStatus:status});};
const managementActions=['hidden','upload','edit','replace','publish','hide','reorder','delete'];
const writes=['edit','replace','publish','hide','delete'];
const allow=(id,action,document=null)=>authorization.decide(id,key(action),document?.id||'*',document?{document}:{}).effective;
// Il diritto di pubblicare non rende visibili i documenti nascosti.
export const canReadDocument=(id,doc)=>allow(id,doc.visible?'read':'hidden',doc);
export const canEnterDocumentManagement=id=>managementActions.some(a=>authorization.potentialScopes(id,key(a),{ignorePrivacy:true}).length>0);
export const hasDocumentWriteMandate=id=>managementActions.some(a=>a!=='hidden'&&authorization.potentialScopes(id,key(a),{ignorePrivacy:true}).length>0);
export function documentWriteGate(...actions){
 return (req,res,next)=>{
  if(!actions.some(a=>authorization.potentialScopes(req.user.id,key(a),{ignorePrivacy:true}).length))return res.status(403).json({error:'Operazione non autorizzata.'});
  if(!hasPrivacyConsent(req.user.id,'administrative'))return res.status(403).json({code:'PRIVACY_REQUIRED',purpose:'administrative',error:'Prima di usare questa funzione scegli nella sezione Privacy.'});
  next();
 };
}
export const documentAccess=id=>({revision:authorization.revision(),management_available:canEnterDocumentManagement(id),write_ack:hasPrivacyConsent(id,'administrative')});
export const documentPermissions=(id,doc)=>Object.fromEntries(['preview','download',...writes].map(action=>[action,canReadDocument(id,doc)&&allow(id,action,doc)]));
export function documentCollection(id,manifest,management){
 const managementAvailable=canEnterDocumentManagement(id);
 // La consultazione normale non mostra bozze, neppure a chi può gestirle.
 const items=manifest.items.filter(d=>(management&&managementAvailable||d.visible)&&canReadDocument(id,d)).map(d=>({...d,permissions:documentPermissions(id,d)}));
 return {authorization_revision:authorization.revision(),write_ack:hasPrivacyConsent(id,'administrative'),revision:management&&managementAvailable?manifest.revision:undefined,items,admin:management&&managementAvailable,management_available:managementAvailable,
  permissions:{upload:allow(id,'upload'),publish:allow(id,'publish'),reorder:allow(id,'reorder')&&items.length===manifest.items.length}};
}
export function assertDocumentFile(id,doc,action){
 if(!canReadDocument(id,doc))deny(404);
 if(!allow(id,action,doc))deny();
}
export function assertDocumentMutation(id,{operation,old,next,items}){
 if(old&&!canReadDocument(id,old))deny(404);
 const require=(action,doc=null)=>{if(!allow(id,action,doc))deny();};
 if(operation==='upload'){
  require('upload');
  if(next.visible)require('publish');
  return;
 }
 if(operation==='reorder'){
  require('reorder');
  if(!items.every(doc=>canReadDocument(id,doc)))deny();
  return;
 }
 if(operation==='delete'){require('delete',old);return;}
 if(operation==='replace')require('replace',old);
 if(old.title!==next.title||old.description!==next.description)require('edit',old);
 if(old.visible!==next.visible)require(next.visible?'publish':'hide',old);
 if(operation==='edit'&&old.title===next.title&&old.description===next.description&&old.visible===next.visible)require('edit',old);
}
