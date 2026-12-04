export const swapSchemaObjects = ['shift_swap_requests','shift_swap_proposals','shift_swap_events','shift_swap_preferences','shift_swap_consents','idx_swap_consents_user','idx_swap_requests_owner','idx_swap_proposals_request','idx_swap_proposals_user'];
export const swapSchema = `
CREATE TABLE IF NOT EXISTS shift_swap_consents (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 choice TEXT NOT NULL CHECK(choice IN ('accept','deny','revoke')), version TEXT NOT NULL,
 policy_hash TEXT NOT NULL, policy_text TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shift_swap_preferences (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 matching INTEGER NOT NULL DEFAULT 0 CHECK(matching IN (0,1)),
 calendar_check INTEGER NOT NULL DEFAULT 0 CHECK(calendar_check IN (0,1))
);
CREATE TABLE IF NOT EXISTS shift_swap_requests (
 id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 offer_json TEXT NOT NULL, wanted_json TEXT NOT NULL, source_json TEXT NOT NULL, input_hash TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('open','agreed','closed','cancelled')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shift_swap_proposals (
 id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES shift_swap_requests(id) ON DELETE CASCADE,
 proposer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 offer_json TEXT NOT NULL, source_json TEXT NOT NULL, input_hash TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','agreed','rejected','withdrawn','approved','refused')),
 owner_outcome TEXT CHECK(owner_outcome IN ('yes','no')), proposer_outcome TEXT CHECK(proposer_outcome IN ('yes','no')),
 owner_applied INTEGER NOT NULL DEFAULT 0, proposer_applied INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shift_swap_events (
 id INTEGER PRIMARY KEY, request_id TEXT NOT NULL REFERENCES shift_swap_requests(id) ON DELETE CASCADE,
 proposal_id TEXT REFERENCES shift_swap_proposals(id) ON DELETE CASCADE,
 actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 event_type TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_swap_consents_user ON shift_swap_consents(user_id,id DESC);
CREATE INDEX IF NOT EXISTS idx_swap_requests_owner ON shift_swap_requests(owner_id,status);
CREATE INDEX IF NOT EXISTS idx_swap_proposals_request ON shift_swap_proposals(request_id,status);
CREATE INDEX IF NOT EXISTS idx_swap_proposals_user ON shift_swap_proposals(proposer_id,status);
`;
