import test from 'node:test';
import assert from 'node:assert/strict';
import {formatCivilDate,formatInstant,formatMonthPeriod,formatMonthName} from '../public/js/date-format.js';
test('date numeriche: zeri, anno completo, validazione e assenza di spostamenti di fuso',()=>{
 assert.equal(formatCivilDate('2026-01-02'),'02/01/2026');
 assert.equal(formatCivilDate('2026-01-02',{short:true}),'02/01');
 for(const value of ['2026-02-30','2026-1-2',null,'<script>'])assert.equal(formatCivilDate(value),'—');
 assert.equal(formatMonthPeriod('2028-02-15'),'01/02 – 29/02/2028');
});
test('istanti Europe/Rome: SQLite UTC, cambio giorno e ora legale/solare',()=>{
 assert.equal(formatInstant('2026-01-01 23:30:00'),'02/01/2026, 00:30');
 assert.equal(formatInstant('2026-03-29T00:30:00Z'),'29/03/2026, 01:30');
 assert.equal(formatInstant('2026-03-29T01:30:00Z'),'29/03/2026, 03:30');
 assert.equal(formatInstant('2026-10-25T00:30:00Z'),'25/10/2026, 02:30');
 assert.equal(formatInstant('2026-10-25T01:30:00Z'),'25/10/2026, 02:30');
 assert.equal(formatInstant('2026-01-01T23:30:00Z',{shortDate:true,withTime:false}),'02/01');
 for(const value of [null,'','invalid'])assert.equal(formatInstant(value),'—');
});

test('nomi dei mesi italiani: intestazioni, selettori e date civili valide',()=>{
 assert.equal(formatMonthName('2026-12-01'),'dicembre 2026');
 assert.equal(formatMonthName('2026-12-01',{heading:true}),'Dicembre 2026');
 assert.equal(formatMonthName('2027-01-31',{heading:true}),'Gennaio 2027');
 for(const value of [null,'','2026-02-30','2026-13-01'])assert.equal(formatMonthName(value,{heading:true}),'—');
});
