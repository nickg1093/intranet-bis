import { substantiveHash, compatibleChoice } from './privacy-policy.js';
import db from '../config/database.js';
import { legalNotice, legalNoticeHash, legalReferences } from './legal-notice.js';

// The authorization wording has one canonical source in the published notice.
const crewConsentText=legalNotice.html.match(/<p id="crew-calendar-consent">([^<]+)<\/p>/)?.[1];
if(!crewConsentText)throw Error('Testo autorizzazione Equipaggio mancante.');
const definitions = {
  crew_calendar:{version:'2026-12-05.1',kind:'consent',title:'Equipaggio da calendario',icon:'i-users',text:crewConsentText},
  administrative: { version:'2026-11-19.1', kind:'acknowledgement', title:'Gestione amministrativa e riservatezza', icon:'i-lock',
    text:'Le funzioni amministrative consentono di gestire account, qualifiche, assegnazioni e backup cifrati. Uso questi accessi solo per la gestione autorizzata dell’app; non divulgo account, dati personali, chiavi o backup. Verifico l’identità prima di approvare una registrazione o assegnare privilegi. Il calendario non è consultabile dall’interfaccia amministrativa, ma chi dispone di server e chiavi può tecnicamente accedere all’archivio. Conservo chiavi e backup separati, segnalo accessi anomali al titolare e applico le richieste di cancellazione anche ai ripristini. Questa presa visione non sostituisce istruzioni e autorizzazioni documentate del titolare.' },
  operational: { version:'2026-11-19.1', kind:'acknowledgement', title:'Informazioni operative indipendenti', icon:'i-tide',
    text:'L’app è indipendente e priva di collegamenti con l’azienda. Portate e soglie delle imbarcazioni sono riferimenti raccolti dal personale, non certificazioni. Marea, MOSE, orari e posizioni simulate possono essere incompleti o non aggiornati. Prima di decidere un transito o svolgere un’attività verifica dati ufficiali, istruzioni e procedure aziendali. La conferma attesta la lettura, non è consenso privacy né rinuncia a diritti o responsabilità previste dalla legge.' },
  calendar: { version:'2026-11-19.1', kind:'consent', title:'Calendario personale facoltativo', icon:'i-calendar',
    text:'Acconsento al salvataggio dei miei turni, orari, causali ordinarie, note e indennità per ottenere calendario e riepiloghi personali. Titolare: Nicolò Giada, nick.giada93@gmail.com. La scelta è facoltativa: il rifiuto disabilita solo il calendario. Non vengono raccolte causali sanitarie: sono disponibili Assenza generica e Ferie. Il database remoto su GitHub è cifrato AES-256-GCM; il server lo decifra per funzionare: non è cifratura end-to-end e gli operatori tecnici con chiavi possono accedere. Le note non devono contenere diagnosi o dati di terzi. I dati restano fino alla cancellazione richiesta o alla revoca con cancellazione dall’archivio attivo; le copie cifrate GitHub pregresse restano soggette a gestione separata. Posso scaricare i miei dati, revocare o chiedere cancellazione dall’area Privacy. La revoca non rende illecito il trattamento precedente.' },
  discussion: { version:'2026-11-19.1', kind:'consent', title:'Discussioni tra colleghi', icon:'i-users',
    text:'Acconsento alla pubblicazione dei miei messaggi con nome, cognome, qualifica e data/ora agli utenti approvati Comandante e Ispettore. Durante la consultazione una filigrana mostra il mio nome, cognome, email, matricola e codice temporale: questi dati compariranno in eventuali screenshot. Il compositore non è marcato. Il pattern è un deterrente, non una prova forense. La Discussione non sostituisce canali e procedure ufficiali: descrivo fatti utili con rispetto, senza dati sanitari, accuse personali o informazioni riservate aziendali. Ogni catena resta 30 giorni dall’ultima risposta; una risposta rinnova la durata dell’intera catena. Posso rifiutare senza perdere le altre funzioni. Revocando, l’accesso si blocca e i miei testi vengono rimossi dall’archivio attivo mantenendo riferimenti minimi per le risposte; le copie cifrate GitHub richiedono gestione separata. Titolare e diritti: Nicolò Giada, nick.giada93@gmail.com, informativa Privacy.' }
};
export const policies = Object.freeze(Object.fromEntries(Object.entries(definitions).map(([key, policy]) => [key, {
  ...policy, notice_hash: legalNoticeHash,
  notice_url: key==='crew_calendar'?'/legal.html#crew-calendar':`/legal.html#${key}`, notice_version: legalNotice.version,
  references: [legalReferences.gdpr, legalReferences.code, ...(policy.kind === 'consent' ? [legalReferences.consent] : []),
    ...(key === 'operational' ? [legalReferences.open, legalReferences.cookies] : [])]
}])));
db.prepare('INSERT OR IGNORE INTO privacy_notice_documents(hash,version,html) VALUES(?,?,?)')
  .run(legalNoticeHash, legalNotice.version, legalNotice.html);
export const policyHash = key => substantiveHash(policies[key]);
let choiceStatement;
const choiceFor = (userId,key) => {
  choiceStatement??=db.prepare('SELECT choice, created_at, policy_hash, policy_text FROM privacy_events WHERE user_id=? AND purpose=? ORDER BY id DESC LIMIT 1');
  const latest = choiceStatement.get(userId,key);
  const event = compatibleChoice(latest, policies[key]);
  return event ? { choice:event.choice, created_at:event.created_at } : null;
};
export function hasPrivacyConsent(userId,key){return Object.hasOwn(policies,key)&&choiceFor(userId,key)?.choice==='accept';}
export function privacyState(userId) {
  return Object.fromEntries(Object.keys(policies).map(key => {
    const event = choiceFor(userId,key);
    const previous = db.prepare('SELECT choice FROM privacy_events WHERE user_id=? AND purpose=? ORDER BY id DESC LIMIT 1').get(userId,key);
    const hasData = key === 'calendar' ? Boolean(db.prepare('SELECT 1 FROM personal_shifts WHERE user_id=? LIMIT 1').get(userId))
      : key === 'discussion' ? Boolean(db.prepare("SELECT 1 FROM boat_chat_messages WHERE user_id=? AND body<>'' LIMIT 1").get(userId)) : false;
    return [key, { ...(event || { choice:'unset', created_at:null }), previous_choice:previous?.choice || 'unset', has_data:hasData }];
  }));
}
export function requirePrivacy(key) {
  return (req,res,next) => {
    if (choiceFor(req.user.id,key)?.choice !== 'accept') return res.status(403).json({ code:'PRIVACY_REQUIRED', purpose:key, error:'Prima di usare questa funzione scegli nella sezione Privacy.' });
    next();
  };
}
