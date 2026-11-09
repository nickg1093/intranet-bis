import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

const testDirectory = mkdtempSync(path.join(os.tmpdir(), 'intranet-bis-tests-'));
process.env.NODE_ENV = 'test';
process.env.DB_PATH = path.join(testDirectory, 'test.sqlite');
process.env.GITHUB_TOKEN = '';
process.env.GITHUB_DATA_REPO = '';
process.env.DATA_ENCRYPTION_KEY = '';
const [{ tideInternals }, { getDepartures }, { default: db }] = await Promise.all([
  import('../src/services/tide.service.js'),
  import('../src/services/gtfs.service.js'),
  import('../src/config/database.js')
]);
after(() => {
  db.close();
  rmSync(testDirectory, { recursive: true, force: true });
});

test('interpreta la data del Centro Maree come ora solare UTC+1 e converte metri in centimetri', () => {
  assert.equal(tideInternals.parseSourceDate('2026-07-01 10:00:00').toISOString(), '2026-07-01T09:00:00.000Z');
  assert.equal(tideInternals.valueInCentimetres('-0.13 m', 100), -13);
  assert.equal(tideInternals.valueInCentimetres('-999', 100), null);
});

test('raggruppa le partenze in corse e non mostra orari di arrivo', () => {
  const result = getDepartures('2026-11-09');
  assert.equal(result.available, true);
  assert.ok(result.trips.length > 0);
  assert.ok(result.trips.every(trip => trip.stops.length > 0));
  assert.equal(result.departureCount, result.trips.reduce((sum, trip) => sum + trip.stops.length, 0));
  assert.ok(result.trips.every(trip => trip.stops.every(stop => /^\d{1,3}:\d{2}:\d{2}$/.test(stop.time))));
});
