// Data minimisation: pending registrations and security OTPs have no use after expiry.
// Reuse the tracked database so removal is included in the existing encrypted persistence.
export function pruneExpiredOtps(db, now = new Date()) {
  const cutoff = now.toISOString();
  db.prepare("DELETE FROM assisted_otp_audit WHERE julianday(created_at) <= julianday(?) - 90").run(cutoff);
  db.prepare("DELETE FROM registration_attempts WHERE julianday(created_at) <= julianday(?) - 7").run(cutoff);
  return db.prepare("DELETE FROM otps WHERE julianday(expires_at) <= julianday(?)").run(cutoff).changes;
}
