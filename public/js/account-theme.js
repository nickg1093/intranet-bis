// Account theme is applied only from authenticated server state.
export function applyAccountTheme(theme){
 const root=document.documentElement;
 root.dataset.accountTheme=['light','dark'].includes(theme)?theme:'system';
 root.dataset.theme=root.dataset.accountTheme==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):root.dataset.accountTheme;
}
export async function fetchThemeAccount(){
 const response=await fetch('/api/auth/me',{cache:'no-store'});
 if(!response.ok)throw Object.assign(Error('Account non disponibile.'),{status:response.status});
 const account=await response.json();
 if(!Number.isSafeInteger(account.id))throw Error('Account non disponibile.');
 return account;
}
export async function saveAccountTheme(accountId,theme){
 const response=await fetch('/api/preferences/theme',{method:'PUT',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({theme,account_id:accountId})});
 if(!response.ok)throw Object.assign(Error('Tema non salvato. Riprova.'),{status:response.status});
 return (await response.json()).theme;
}
