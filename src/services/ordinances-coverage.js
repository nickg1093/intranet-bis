// Inclusion policy: prefer recall; line-service evidence is informational, never a gate.
const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const water=/\b(?:acque[oaie]|navigazion\w*|nautic\w*|marittim\w*|lagunar\w*|laguna|canal[ei]|rii|rio|imbarcazion\w*|natant\w*|approd\w*|pontil\w*|moto ondoso|specchi[oa] acque[oi]|gondol\w*)\b/;
const dry=/\b(?:pedonal\w*|stradal\w*|terrestr\w*|traffico veicolar\w*|circolazione veicolar\w*)\b/;
const islands=/\b(?:venezia|giudecca|lido|murano|burano|mazzorbo|torcello|pellestrina|sant'erasmo|sant erasmo|san pietro in volta|sacca fisola|sant'elena|vignole|san michele|santa cristina|san servolo|san lazzaro|certosa|sant'andrea|malamocco|laguna|isole)\b/;
export function municipalCoverage({ambito='',luogo='',title='',description=''}={}){
 const area=norm(ambito),place=norm(luogo).replace(/[’‘]/g,"'"),subject=norm(title||description);
 if(water.test(area)||water.test(subject)){
  return islands.test(place)||islands.test(subject)?'pertinente':'da verificare';
 }
 if(dry.test(area)&&!water.test(subject))return 'estranea';
 return 'da verificare';
}
export function ordinanceCoverage(record){
 if(record.source==='comune')return municipalCoverage(record);
 if(record.source==='laguna')return 'pertinente'; // official dedicated ordinance list
 if(record.analysis?.zones?.length||record.indexZones?.length)return 'pertinente';
 return 'da verificare';
}
