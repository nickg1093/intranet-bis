// Una copia per versione, condivisa dalle prove di scelta: evita duplicazioni
// dell'informativa in ogni evento utente e riduce snapshot e banda remota.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
export const legalNotice = Object.freeze({
  version: '2026-11-22.1',
  html: readFileSync(new URL('../../public/legal.html', import.meta.url), 'utf8').replace(/\r\n/g,'\n')
});
export const legalNoticeHash = createHash('sha256').update(legalNotice.html).digest('hex');
export const legalReferences = Object.freeze({
  gdpr: { label: 'GDPR: artt. 5–7, 12–22, 25 e 32', url: 'https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:32016R0679' },
  code: { label: 'Codice Privacy: D.Lgs. 196/2003, modificato dal D.Lgs. 101/2018', url: 'https://www.garanteprivacy.it/codice' },
  consent: { label: 'EDPB: Linee guida 05/2020 sul consenso', url: 'https://www.edpb.europa.eu/documents/guideline/guidelines-052020-on-consent-under-regulation-2016679_en' },
  cookies: { label: 'Art. 122 Codice Privacy · Garante, Linee guida 10/06/2021', url: 'https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9677876' },
  open: { label: 'D.Lgs. 36/2006, modificato dal D.Lgs. 200/2021 · open data', url: 'https://www.gazzettaufficiale.it/eli/id/2021/11/30/21G00213/SG' }
});
