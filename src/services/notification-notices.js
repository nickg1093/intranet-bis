// Curated, version-controlled notices. No automatic weather, transport or company feeds.
import {readFileSync} from 'node:fs';
const source=JSON.parse(readFileSync(new URL('../../resources/notification-notices.json',import.meta.url),'utf8'));
const ids=new Set();
for(const n of source){
 if(typeof n.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,79}$/.test(n.id)||ids.has(n.id)||!['system','operational'].includes(n.category)||typeof n.title!=='string'||!n.title.trim()||n.title.length>100||typeof n.detail!=='string'||!n.detail.trim()||n.detail.length>600||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(n.created_at)||!Number.isFinite(Date.parse(n.created_at.replace(' ','T')+'Z'))||n.expires_at!=null&&(!Number.isFinite(Date.parse(n.expires_at.replace(' ','T')+'Z'))||n.expires_at<=n.created_at))throw Error('Avviso notifiche non valido.');
 if(n.home_once!==undefined&&n.home_once!==true||n.section!==undefined&&n.section!=='crew-calendar'||n.home_once&&(!n.section||n.category!=='system'||n.action_label!=='Leggi l’informativa'))throw Error('Destinazione avviso non valida.');
 ids.add(n.id);
}
export function publishedNotices(now=new Date(Date.now())){
 const stamp=now.toISOString().slice(0,19).replace('T',' ');
 return source.filter(n=>n.created_at<=stamp&&(!n.expires_at||n.expires_at>stamp));
}
