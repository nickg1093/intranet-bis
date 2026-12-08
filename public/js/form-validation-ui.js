// Native constraint semantics, app-owned accessible inline feedback.
let installed=false,first=null;
const activeErrors=new Map();
const target=n=>n.tagName==='SELECT'&&n.hidden?document.getElementById(n.id+'-trigger')||n:n;
function clear(n){const item=activeErrors.get(n);if(!item)return;activeErrors.delete(n);item.message.remove();item.control.removeAttribute('aria-invalid');if(item.described===null)item.control.removeAttribute('aria-describedby');else item.control.setAttribute('aria-describedby',item.described);}
function message(n){
 const v=n.validity;
 if(v.valueMissing)return n.type==='checkbox'?'Conferma questa scelta per continuare.':'Compila questo campo.';
 if(v.typeMismatch&&n.type==='email')return 'Inserisci un indirizzo email valido.';
 if(v.patternMismatch)return n.placeholder==='GG/MM/AAAA'?'Inserisci la data nel formato GG/MM/AAAA.':n.closest('.shift-picker-wrap')?'Inserisci ore e minuti nel formato HH:MM.':'Controlla il formato del valore inserito.';
 if(v.tooShort)return 'Inserisci almeno '+n.minLength+' caratteri.';
 if(v.tooLong)return 'Inserisci al massimo '+n.maxLength+' caratteri.';
 if(v.rangeUnderflow)return 'Il valore minimo è '+n.min+'.';
 if(v.rangeOverflow)return 'Il valore massimo è '+n.max+'.';
 return n.validationMessage||'Controlla il valore inserito.';
}
export function initFormValidation(){
 if(installed)return;installed=true;
 document.addEventListener('invalid',e=>{
  const n=e.target;if(!n.validity||!n.isConnected)return;e.preventDefault();
  const control=target(n);if(!control.getClientRects().length)return;
  if(first)return;first=n;queueMicrotask(()=>{first=null;});
  clear(n);
  const field=control.closest('.field')||control.closest('label')||control.parentElement;
  const error=document.createElement('p');error.className='field-validation-error';error.id='field-error-'+(n.id||String(Math.random()).slice(2));error.setAttribute('role','alert');error.textContent=message(n);
  const described=control.getAttribute('aria-describedby');control.setAttribute('aria-describedby',[described,error.id].filter(Boolean).join(' '));control.setAttribute('aria-invalid','true');field.append(error);
  activeErrors.set(n,{control,message:error,described});control.focus();
 },true);
 for(const type of ['input','change'])document.addEventListener(type,e=>clear(e.target),true);
 document.addEventListener('reset',e=>{for(const n of activeErrors.keys())if(e.target.contains(n))clear(n);},true);
 new MutationObserver(()=>{for(const [n,{control}]of activeErrors)if(!n.isConnected||!control.getClientRects().length)clear(n);}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open']});
}
