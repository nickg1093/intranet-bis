import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import bcrypt from 'bcryptjs';
import { holiday, isFestive, isSunday, shiftTotals, sumTotals, validDate } from '../src/services/shift-math.js';
import { formatDate, toIsoDate } from '../public/js/shift-pickers.js';

test('le date sono mostrate in formato italiano e validate prima del salvataggio', () => {
  assert.equal(formatDate('2026-11-16'), '16/11/2026');
  assert.equal(toIsoDate('16/11/2026'), '2026-11-16');
  assert.equal(toIsoDate('31/02/2026'), '');
});

test('conteggia in minuti secondo le formule del foglio e il totale del prospetto', () => {
  assert.equal(validDate('2026-02-29'), false);
  const full = { shift_date: '2026-11-15', code: 'LAA3', start_time: '18:00', end_time: '00:20', paid_minutes: 380, note: '' };
  assert.deepEqual(shiftTotals(full), { worked: 380, night: 140, night_ferial: 140, overtime: -10, overtime_gross: 0, shortfall: 10,
    compensatory: 0, overtime_ferial: -10, overtime_festive: 0, festive_night: 0 });
  const unknown = { shift_date: '2026-11-15', code: 'LAA2', start_time: '10:15', end_time: '18:10', paid_minutes: 445, note: '' };
  assert.equal(shiftTotals(unknown).night, 0);
  assert.equal(shiftTotals(unknown).overtime, 55);
  assert.equal(shiftTotals({ shift_date: '2026-11-16', kind: 'comp_rest', code: 'Riposo compensativo', start_time: '00:00', end_time: '00:00', paid_minutes: 0, note: '' }).overtime, -390);
});

test('i turni oltre mezzanotte restano nel giorno di servizio per il festivo', () => {
  assert.equal(isSunday('2026-11-15'), true);
  assert.equal(isFestive('2026-11-15'), false);
  assert.deepEqual(holiday('2026-11-21'), { type: 'territorial', name: 'Madonna della Salute (Venezia)', shortName: 'Salute' });
  assert.equal(isFestive('2026-11-21'), true);
  assert.equal(isFestive('2025-10-04'), false);
  assert.equal(holiday('2026-10-04')?.type, 'national');
  assert.equal(isSunday('2026-10-04'), true);
  assert.equal(isFestive('2026-04-05'), false); // Pasqua: domenica, non voce separata nell'elenco Excel.
  assert.equal(isFestive('2026-04-06'), true);  // Lunedì dell'Angelo.
  assert.equal(isFestive('2027-03-28'), false); // Pasqua dell'anno successivo.
  assert.equal(holiday('2027-03-29')?.shortName, 'Pasq.');
  assert.equal(holiday('2031-11-21')?.type, 'territorial');
  const festive = shiftTotals({ shift_date: '2026-11-21', code: 'F1', start_time: '20:00', end_time: '02:00', paid_minutes: 360, note: '' });
  assert.equal(festive.festive_night, 240);
  assert.equal(festive.night_ferial, 0);
  assert.equal(shiftTotals({ shift_date: '2026-11-20', code: 'F2', start_time: '22:00', end_time: '02:00', paid_minutes: 240, note: '' }).festive_night, 0);
});

test('saldo mensile Excel: ore oltre soglia meno carenze e riposi compensativi', () => {
  const shifts = [
    { shift_date: '2026-11-16', code: 'A', start_time: '06:00', end_time: '13:00', paid_minutes: 420, note: '' },
    { shift_date: '2026-11-17', code: 'B', start_time: '06:00', end_time: '12:00', paid_minutes: 360, note: '' },
    { shift_date: '2026-11-18', kind: 'comp_rest', code: 'Riposo compensativo', start_time: '00:00', end_time: '00:00', paid_minutes: 0, note: '' }
  ];
  const totals = sumTotals(shifts);
  assert.equal(totals.overtime_gross, 30);
  assert.equal(totals.shortfall, 30);
  assert.equal(totals.compensatory, 390);
  assert.equal(totals.overtime, -390);
  assert.equal(totals.overtime_ferial, -390);
  const split = sumTotals([
    { shift_date: '2026-11-22', code: 'M', start_time: '06:00', end_time: '09:00', paid_minutes: 180, note: '' },
    { shift_date: '2026-11-22', code: 'P', start_time: '14:00', end_time: '18:00', paid_minutes: 240, note: '' }
  ]);
  assert.equal(split.overtime_gross, 30);
  assert.equal(split.shortfall, 0);
  assert.equal(split.overtime_ferial, 30);
  assert.equal(split.overtime_festive, 0);
  const holidayOvernight = sumTotals([{ shift_date: '2026-11-21', code: 'F3', start_time: '18:00', end_time: '02:00', paid_minutes: 480, note: '' }]);
  assert.equal(holidayOvernight.overtime_festive, 90);
  assert.equal(holidayOvernight.overtime_ferial, 0);
  assert.equal(holidayOvernight.festive_night, 240);
});

test('causali e contatori mensili distinguono giorni, ore festive e mancato riposo', () => {
  const base = { start_time: '08:00', end_time: '14:30', paid_minutes: 390, note: '' };
  const absent = (date, kind, code) => ({ shift_date: date, kind, code, start_time: '00:00', end_time: '00:00', paid_minutes: 0, note: '' });
  const totals = sumTotals([
    absent('2026-11-21', 'law104', 'Permesso L.104'),
    absent('2026-11-23', 'rest', 'Riposo'),
    { ...base, shift_date: '2026-11-22', kind: 'missed_rest', code: 'Mancato riposo' },
    { ...base, shift_date: '2026-11-21', code: 'LAA1' },
    { ...base, shift_date: '2026-11-29', code: 'LAA2' }
  ]);
  assert.equal(totals.law104_days, 1);
  assert.equal(totals.non_worked_days, 1);
  assert.equal(totals.holiday_not_enjoyed, 1);
  assert.equal(totals.rests, 1);
  assert.equal(totals.missed_rest_days, 1);
  assert.equal(totals.missed_rest, 390);
  assert.equal(totals.festive_work_days, 1);
  assert.equal(totals.festive_work, 390);
  assert.equal(totals.sunday_work_days, 1);
  assert.equal(totals.overtime, 0);
});

test('una domenica festiva lavorata conta soltanto come festiva anche con più turni', () => {
  const shift = (shift_date, start_time, end_time, paid_minutes) => ({ shift_date, code:'A', start_time, end_time, paid_minutes, note:'' });
  const holidayShifts = [shift('2026-10-04','06:00','10:00',240),shift('2026-10-04','14:00','17:00',180)];
  const holidayTotals = sumTotals(holidayShifts);
  assert.equal(holidayTotals.sunday_work_days,0);
  assert.equal(holidayTotals.festive_work_days,1);
  assert.equal(holidayTotals.festive_work,390);
  assert.equal(holidayTotals.overtime_festive,30);
  const month = sumTotals([...holidayShifts,shift('2026-10-11','08:00','14:30',390)]);
  assert.equal(month.sunday_work_days,1);
  assert.equal(month.festive_work_days,1);
});

test('totale lavorato dagli orari e totale retribuito restano distinti dopo le pause', () => {
  const totals = sumTotals([
    { shift_date: '2026-11-16', code: 'A', start_time: '08:00', end_time: '16:00', paid_minutes: 450, note: '' },
    { shift_date: '2026-11-17', code: 'B', start_time: '20:00', end_time: '02:00', paid_minutes: 360, note: '' },
    { shift_date: '2026-11-18', kind: 'rest', code: 'Riposo', start_time: '00:00', end_time: '00:00', paid_minutes: 0, note: '' }
  ]);
  assert.equal(totals.worked_actual, 840);
  assert.equal(totals.paid_total, 810);
  assert.equal(sumTotals([{ shift_date: '2026-11-16', code: 'C', start_time: '08:00', end_time: '14:30', paid_minutes: 390, note: '' }]).worked_actual, 390);
});

test('turni personali isolati, serie futura e catalogo protetto', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'intranet-shifts-'));
  process.env.DB_PATH = path.join(directory, 'test.db');
  process.env.GITHUB_TOKEN = '';
  process.env.GITHUB_DATA_REPO = '';
  process.env.NODE_ENV = 'test';
  const { default: db } = await import('../src/config/database.js');
  const { default: app } = await import('../src/app.js');
  const hash = bcrypt.hashSync('TestPass12345!', 10);
  for (const n of [1, 2]) db.prepare('INSERT INTO users (matricola,nome,cognome,email,password_hash,verified,approved_at) VALUES (?,?,?,?,?,1,CURRENT_TIMESTAMP)').run(`SHIFT${n}`, 'Test', String(n), `shift${n}@example.invalid`, hash);
  const server = createServer(app);
  const { grantFixturePrivacy } = await import('../scripts/privacy-test-fixture.mjs'); grantFixturePrivacy(db);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (url, method = 'GET', body, cookie = '') => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body) });
  try {
    assert.equal((await request('/api/shifts/catalog')).status, 401);
    assert.equal((await request('/api/shifts/detail?code=LAD1&date=2026-11-15')).status, 401);
    const cookies = [];
    for (const n of [1, 2]) cookies.push((await request('/api/auth/login', 'POST', { matricola: `SHIFT${n}`, password: 'TestPass12345!' })).headers.get('set-cookie').split(';')[0]);
    const catalog = await (await request('/api/shifts/catalog', 'GET', null, cookies[0])).json();
    db.prepare("UPDATE users SET professional_role = 'captain' WHERE matricola = 'SHIFT1'").run();
    assert.ok(catalog.items.find(item => item.codice === 'LAA1'));
    assert.equal(catalog.items.find(item => item.codice === 'LBA4').turno_macchina, 'LBA0');
    const detail = await (await request('/api/shifts/detail?code=LAD1&date=2026-11-15', 'GET', null, cookies[0])).json();
    assert.equal(detail.trips.find(trip => trip.id === 'A_SMAR_AERO_17').end.slice(0, 5), '14:56');
    assert.equal((await request('/api/shifts/detail?code=LAD1&date=2028-11-15', 'GET', null, cookies[0])).status, 404);
    const body = { shift_date: '2026-11-16', code: 'LAA1', start_time: '06:00', end_time: '12:30', paid_minutes: 390, note: '', interval_days: 4, until: '2026-11-28', extras: { agent10: 1, agent15: 0, cash: 1, meal: 1 } };
    assert.equal((await request('/api/shifts/', 'POST', body, cookies[0])).status, 201);
    const url = '/api/shifts/?from=2026-11-01&to=2026-11-30';
    const mine = await (await request(url, 'GET', null, cookies[0])).json();
    assert.equal(mine.daily_totals, undefined); // Il calendario normale non scarica il dettaglio.
    assert.equal(mine.items.length, 4);
    assert.equal(mine.totals.worked, 1560);
    assert.equal(mine.totals.agent10, 4);
    assert.equal(mine.totals.cash, 4);
    assert.equal(mine.totals.meal, 4);
    const automaticOrange = await request('/api/shifts/', 'POST', { shift_date: '2026-12-01', code: 'LAA1', start_time: '06:00', end_time: '12:30' }, cookies[0]);
    assert.equal(automaticOrange.status, 201);
    const autoItems = (await (await request('/api/shifts/?from=2026-12-01&to=2026-12-01', 'GET', null, cookies[0])).json()).items;
    assert.deepEqual(autoItems[0].extras, { agent10: 0, agent15: 1, cash: 1, meal: 1 });
    assert.equal((await request('/api/shifts/', 'POST', { shift_date: '2026-12-02', kind: 'missed_rest', start_time: '07:00', end_time: '14:00' }, cookies[0])).status, 201);
    assert.equal((await request('/api/shifts/', 'POST', { shift_date: '2026-12-03', kind: 'law104' }, cookies[0])).status, 400);
    assert.equal((await request('/api/shifts/', 'POST', { shift_date: '2026-12-03', kind: 'absence' }, cookies[0])).status, 201);
    const newKinds = await (await request('/api/shifts/?from=2026-12-01&to=2026-12-03', 'GET', null, cookies[0])).json();
    assert.equal(newKinds.totals.missed_rest, 420);
    assert.equal(newKinds.totals.missed_rest_days, 1);
    assert.equal(newKinds.totals.absence_days, 1);
    assert.equal(newKinds.totals.overtime, 0);
    const annualUrl = '/api/shifts/annual?year=2026';
    assert.equal((await request(annualUrl)).status,401);
    assert.equal((await request('/api/shifts/annual?year=2026-11','GET',null,cookies[0])).status,400);
    const annual = await (await request(annualUrl,'GET',null,cookies[0])).json();
    assert.deepEqual(annual.months.map(month=>month.date),['2026-11-01','2026-12-01']);
    assert.deepEqual(annual.months[0].totals,mine.totals);
    assert.deepEqual(annual.months[1].totals,newKinds.totals);
    assert.equal(annual.totals.paid_total,mine.totals.paid_total+newKinds.totals.paid_total);
    assert.equal(annual.totals.meal,mine.totals.meal+newKinds.totals.meal);
    assert.equal(annual.items,undefined);
    assert.equal((await (await request(annualUrl,'GET',null,cookies[1])).json()).item_count,0);
    assert.equal((await request('/api/shifts/', 'POST', { ...body, extras: { agent10: -1 } }, cookies[0])).status, 400);
    assert.equal((await request('/api/shifts/', 'POST', { ...body, extras: { agent10: 2 } }, cookies[0])).status, 400);
    assert.equal(mine.special_days['2026-11-15'], undefined);
    assert.equal(mine.special_days['2026-11-21'].holiday.type, 'territorial');
    assert.equal((await request('/api/shifts/', 'POST', { shift_date: '2026-11-18', kind: 'comp_rest', note: '' }, cookies[0])).status, 201);
    const withRest = await (await request(url + '&detail=1', 'GET', null, cookies[0])).json();
    assert.equal(withRest.totals.overtime, -390);
    assert.equal(withRest.daily_totals.find(day => day.date === '2026-11-18').totals.overtime_ferial, -390);
    for (const key of ['overtime_ferial', 'overtime_festive', 'worked_actual', 'paid_total', 'comp_rests', 'agent10', 'non_worked_days'])
      assert.equal(withRest.daily_totals.reduce((sum, day) => sum + day.totals[key], 0), withRest.totals[key]);
    assert.equal((await (await request(url, 'GET', null, cookies[1])).json()).items.length, 0);
    const automatic = await request('/api/shifts/', 'POST', { shift_date: '2026-11-17', code: 'LIBERO', start_time: '09:00', end_time: '16:00', note: '' }, cookies[1]);
    assert.equal(automatic.status, 201);
    assert.equal((await (await request(url, 'GET', null, cookies[1])).json()).totals.worked, 420);
    const catalogSeries = await request('/api/shifts/', 'POST', { shift_date: '2026-11-19', code: 'LAA1',
      start_time: '06:00', end_time: '12:30', paid_minutes: 390, interval_days: 2,
      until: '2026-11-23', follow_catalog: true }, cookies[1]);
    assert.equal(catalogSeries.status, 201);
    const afterCatalog = (await (await request(url, 'GET', null, cookies[1])).json()).items.filter(item => item.code === 'LAA1');
    assert.equal(afterCatalog.length, 3);
    assert.ok(afterCatalog.every(item => item.start_time === '06:00' && item.end_time === '12:30' && item.paid_minutes === 390));
    const catalogUpdate = await request(`/api/shifts/${afterCatalog[0].id}`, 'PUT', {
      shift_date: '2026-11-19', code: 'LAA1', start_time: '09:00', end_time: '16:00',
      scope: 'future', follow_catalog: true }, cookies[1]);
    assert.equal(catalogUpdate.status, 200);
    assert.equal((await catalogUpdate.json()).updated, 3);
    const outOfPeriod = await request('/api/shifts/', 'POST', { shift_date: '2027-05-01', code: 'LAA1',
      start_time: '06:00', end_time: '12:30', interval_days: 1,
      until: '2027-05-03', follow_catalog: true }, cookies[1]);
    assert.equal(outOfPeriod.status, 400);
    const id = mine.items[1].id;
    assert.equal((await request(`/api/shifts/${id}`, 'PUT', { ...body, shift_date: '2026-11-20', code: 'EDIT', scope: 'future' }, cookies[1])).status, 404);
    assert.equal((await request(`/api/shifts/${id}`, 'PUT', { ...body, shift_date: '2026-11-20', code: 'EDIT', scope: 'future_code' }, cookies[0])).status, 200);
    assert.equal((await (await request(url, 'GET', null, cookies[0])).json()).items.filter(item => item.code === 'EDIT').length, 3);
    assert.equal((await request(`/api/shifts/${id}?scope=future_code`, 'DELETE', null, cookies[0])).status, 200);
    assert.equal((await (await request(url, 'GET', null, cookies[0])).json()).items.length, 2);
    const withoutCode = await request('/api/shifts/', 'POST', { shift_date: '2026-11-18',
      start_time: '08:00', end_time: '15:00', extras: { meal: 1, cash: 1 } }, cookies[1]);
    assert.equal(withoutCode.status, 201);
    const personal = await (await request(url, 'GET', null, cookies[1])).json();
    assert.ok(personal.items.some(item => item.code === 'Turno libero' && item.paid_minutes === 420));
    assert.equal(personal.totals.meal, 5); // Quattro turni da almeno 6h30 più quello manuale.
    const forever = await request('/api/shifts/', 'POST', { shift_date: '2027-01-01', code: 'LIBERO',
      start_time: '08:00', end_time: '15:00', interval_days: 7, repeat_forever: true,
      color: 'violet', note: 'Serie personale' }, cookies[1]);
    assert.equal(forever.status, 201);
    const january = await (await request('/api/shifts/?from=2027-01-01&to=2027-01-31', 'GET', null, cookies[1])).json();
    const recurring = january.items.filter(item => item.note === 'Serie personale');
    assert.equal(recurring.length, 5);
    assert.ok(recurring.every(item => item.color === 'violet' && item.series_id));
    const later = await (await request('/api/shifts/?from=2030-01-01&to=2030-01-31', 'GET', null, cookies[1])).json();
    assert.ok(later.items.some(item => item.note === 'Serie personale'));
    assert.equal((await request(`/api/shifts/${recurring[1].id}?scope=single`, 'DELETE', null, cookies[1])).status, 200);
    const afterSingleDelete = await (await request('/api/shifts/?from=2027-01-01&to=2027-01-31', 'GET', null, cookies[1])).json();
    assert.equal(afterSingleDelete.items.filter(item => item.note === 'Serie personale').length, 4);
    const futureChange = await request(`/api/shifts/${recurring[2].id}`, 'PUT', {
      shift_date: recurring[2].shift_date, code: 'LIBERO', start_time: '10:00', end_time: '16:00',
      note: 'Serie cambiata', color: 'green', scope: 'future' }, cookies[1]);
    assert.equal(futureChange.status, 200);
    const afterChange = await (await request('/api/shifts/?from=2027-01-01&to=2027-01-31', 'GET', null, cookies[1])).json();
    assert.equal(afterChange.items.filter(item => item.note === 'Serie personale').length, 1);
    assert.equal(afterChange.items.filter(item => item.note === 'Serie cambiata').length, 3);
    const customColor={shift_date:'2028-02-02',code:'LIBERO',start_time:'08:00',end_time:'14:30',color:'#2d6cdf'};
    assert.equal((await request('/api/shifts/','POST',customColor,cookies[0])).status,201);
    const colored=(await (await request('/api/shifts/?from=2028-02-02&to=2028-02-02','GET',null,cookies[0])).json()).items[0];
    assert.equal(colored.color,'#2d6cdf');
    assert.equal((await request(`/api/shifts/${colored.id}`,'PUT',{...customColor,color:'#00cc88',scope:'single'},cookies[0])).status,200);
    const reloaded=(await (await request('/api/shifts/?from=2028-02-02&to=2028-02-02','GET',null,cookies[0])).json()).items[0];
    assert.equal(reloaded.color,'#00cc88');
    assert.equal((await request('/api/shifts/','POST',{...customColor,color:'url(https://example.invalid)'},cookies[0])).status,400);
  } finally {
    await new Promise(resolve => server.close(resolve)); db.close(); await rm(directory, { recursive: true, force: true });
  }
});
