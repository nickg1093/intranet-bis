import {authorization} from './authorization-runtime.js';

const actions=['read','assign','change','correct','remove','copy','confirm','history'];
export const assignmentPermissions=id=>Object.fromEntries(actions.map(a=>[a,authorization.decide(id,'assignments.'+a).effective]));
export const canAssignment=(id,action)=>authorization.decide(id,'assignments.'+action).effective;
export const assignmentDenied=()=>({error:'Operazione non autorizzata.',status:403,code:'CAPABILITY_DENIED'});
export const canEditPlan=id=>['assign','change','correct','remove'].some(a=>canAssignment(id,a));

// La capacità viene scelta dopo la verifica della decorrenza: un client non
// può chiamare «add» una correzione, né presentare una partenza tardiva come
// assegnazione iniziale. Il motore conserva la propria validazione dei turni.
export function planCapability(plan,preview){
 if(preview.operation==='correct')return 'correct';
 if(preview.operation==='remove')return 'remove';
 if(preview.operation==='add')return preview.from===plan.ctx.from?'assign':'change';
 return null;
}
export function authorizePlan(id,plan,preview){
 const action=planCapability(plan,preview);
 return action!==null&&canAssignment(id,action);
}
export function requireAnyAssignment(...actions){
 return (req,res,next)=>{
  if(actions.some(a=>canAssignment(req.user.id,a)))return next();
  return res.status(403).json(assignmentDenied());
 };
}
