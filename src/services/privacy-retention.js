// Data minimisation: pending registrations and security OTPs have no use after expiry.
// Reuse the tracked database so removal is included in the existing encrypted persistence.
export function pruneExpiredOtps(db, now = new Date()) {
  const cutoff = now.toISOString();
  return db.prepare("DELETE FROM otps WHERE julianday(expires_at) <= julianday(?)").run(cutoff).changes;
}
