import test from 'node:test';
import assert from 'node:assert/strict';
import {COAST_INDEX,coastIndexScope,normalizeCoastLinks} from '../scripts/probe-ordinances-capitaneria.mjs';
test('Coast Guard office remains fixed even after navigation',()=>{
 assert.equal(coastIndexScope(COAST_INDEX),true);
 assert.equal(coastIndexScope(COAST_INDEX+'&pagina=2'),true);
 for(const url of [COAST_INDEX.replace('49535','1'),COAST_INDEX+'&ufficio=1',COAST_INDEX.replace('www.guardiacostiera.gov.it','evil.example'),'https://www.guardiacostiera.gov.it/portale/ordinanze/elenco'])assert.equal(coastIndexScope(url),false);
});
test('diagnostic links cannot escape approved origin or retain opaque tokens',()=>{
 const links=normalizeCoastLinks([{href:'/portale/ordinanze/dettaglio?id=1',label:' Ordinanza 1 '},{href:'/portale/ordinanze/dettaglio?id=1',label:' Ordinanza 1 '},{href:'https://evil.example/portale/ordinanze/1',label:'external'},{href:'/portale/ordinanze/dettaglio?token=secret',label:'token'}]);
 assert.equal(links.length,1);assert.equal(links[0].label,'Ordinanza 1');
});
