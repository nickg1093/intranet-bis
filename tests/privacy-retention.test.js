import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { pruneExpiredOtps } from '../src/services/privacy-retention.js';

test('OTP retention deletes expired pending registrations and security requests only', () => {
  const db = new Database(':memory:');
  try {
    db.exec("CREATE TABLE otps (id INTEGER PRIMARY KEY, type TEXT, payload TEXT, expires_at TEXT); CREATE TABLE privacy_events (id INTEGER PRIMARY KEY, choice TEXT); CREATE TABLE users (id INTEGER PRIMARY KEY); CREATE TABLE registration_attempts(id INTEGER PRIMARY KEY,created_at TEXT); INSERT INTO registration_attempts VALUES(1,'2026-11-25T12:00:00.000Z'),(2,'2026-12-01T12:00:00.000Z'); CREATE TABLE assisted_otp_audit(id INTEGER PRIMARY KEY,created_at TEXT); INSERT INTO assisted_otp_audit VALUES(1,'2026-08-01T12:00:00.000Z'),(2,'2026-12-01T12:00:00.000Z');");
    const insert = db.prepare('INSERT INTO otps VALUES (?, ?, ?, ?)');
    insert.run(1, 'REGISTER', 'synthetic pending registration', '2026-12-05T12:00:00.000Z');
    insert.run(2, 'UPDATE_SECURITY', null, '2026-12-05T12:05:00.000Z');
    insert.run(3, 'REGISTER', 'synthetic valid registration', '2026-12-05T12:10:00.000Z');
    db.exec("INSERT INTO users VALUES (1); INSERT INTO privacy_events VALUES (1,'accept');");
    const cutoff = new Date('2026-12-05T12:05:00.000Z');
    assert.equal(pruneExpiredOtps(db, cutoff), 2);
    assert.deepEqual(db.prepare('SELECT id FROM otps').all(), [{id:3}]);
    assert.deepEqual(db.prepare('SELECT * FROM privacy_events').all(), [{id:1,choice:'accept'}]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n,1);
    assert.deepEqual(db.prepare('SELECT id FROM assisted_otp_audit').all(),[{id:2}]);
    assert.deepEqual(db.prepare('SELECT id FROM registration_attempts').all(),[{id:2}]);
    assert.equal(pruneExpiredOtps(db, cutoff), 0);
  } finally { db.close(); }
});
