export const swapSchemaObjects = ['shift_swap_requests','shift_swap_proposals','shift_swap_events','shift_swap_preferences','shift_swap_consents','idx_swap_consents_user','idx_swap_requests_owner','idx_swap_proposals_request','idx_swap_proposals_user','shift_swap_roster_consents','shift_swap_roster','shift_swap_direct','idx_swap_roster_date','shift_swap_edits','shift_swap_roster_auto','shift_swap_roster_exclusions','shift_swap_recovery','idx_swap_recovery_user','shift_swap_roster_receipts','idx_swap_roster_receipts_time','shift_swap_drafts','shift_swap_appearance','idx_swap_roster_consents_user','shift_swap_rest_terms','shift_swap_activity_reads','shift_swap_threads','shift_swap_thread_revisions','shift_swap_thread_events','shift_swap_thread_reads','shift_swap_contact_consents','idx_swap_threads_a','idx_swap_threads_b','idx_swap_threads_offer','idx_swap_thread_events_thread','idx_swap_contact_user'];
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
-- The personal type of rest is fixed in the reviewed proposal; it is
-- moved to the other date, never transferred to the colleague.
CREATE TABLE IF NOT EXISTS shift_swap_rest_terms (
 proposal_id TEXT PRIMARY KEY REFERENCES shift_swap_proposals(id) ON DELETE CASCADE,
 owner_kind TEXT NOT NULL CHECK(owner_kind IN ('rest','comp_rest')),
 proposer_kind TEXT NOT NULL CHECK(proposer_kind IN ('rest','comp_rest'))
);
CREATE TABLE IF NOT EXISTS shift_swap_events (
 id INTEGER PRIMARY KEY, request_id TEXT NOT NULL REFERENCES shift_swap_requests(id) ON DELETE CASCADE,
 proposal_id TEXT REFERENCES shift_swap_proposals(id) ON DELETE CASCADE,
 actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 event_type TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shift_swap_activity_reads (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 event_id INTEGER NOT NULL REFERENCES shift_swap_events(id) ON DELETE CASCADE,
 read_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,event_id)
);
CREATE TABLE IF NOT EXISTS shift_swap_roster_consents (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 choice TEXT NOT NULL CHECK(choice IN ('accept','revoke')), version TEXT NOT NULL, policy_hash TEXT NOT NULL, policy_text TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shift_swap_roster (
 id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 shift_date TEXT NOT NULL, offer_json TEXT NOT NULL, source_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id,shift_date)
);
CREATE TABLE IF NOT EXISTS shift_swap_roster_auto (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 date_from TEXT NOT NULL, date_to TEXT NOT NULL, policy_version TEXT NOT NULL, policy_hash TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shift_swap_roster_exclusions (
 user_id INTEGER NOT NULL REFERENCES shift_swap_roster_auto(user_id) ON DELETE CASCADE,
 shift_date TEXT NOT NULL, PRIMARY KEY(user_id,shift_date)
);
CREATE TABLE IF NOT EXISTS shift_swap_edits (
 id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES shift_swap_requests(id) ON DELETE CASCADE,
 input_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shift_swap_direct (
 request_id TEXT PRIMARY KEY REFERENCES shift_swap_requests(id) ON DELETE CASCADE,
 target_share TEXT NOT NULL, target_rest_share TEXT
);
-- One explicitly saved, private draft per account; not a published request.
CREATE TABLE IF NOT EXISTS shift_swap_drafts (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 revision TEXT NOT NULL, payload_json TEXT NOT NULL,
 calendar_linked INTEGER NOT NULL CHECK(calendar_linked IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- A display preference is independent of the voluntary Bacheca consent.
CREATE TABLE IF NOT EXISTS shift_swap_appearance (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 theme TEXT NOT NULL CHECK(theme IN ('light','dark'))
);
-- Account-scoped technical recovery markers; no shift payload is retained.
CREATE TABLE IF NOT EXISTS shift_swap_recovery (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 operation_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,operation_id)
);
-- Receipt records contain only operation type, a payload hash and non-sensitive counts.
CREATE TABLE IF NOT EXISTS shift_swap_roster_receipts (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 operation_id TEXT NOT NULL, kind TEXT NOT NULL,
 input_hash TEXT, result_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,operation_id),
 CHECK((input_hash IS NULL AND result_json IS NULL) OR (input_hash IS NOT NULL AND result_json IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_swap_roster_receipts_time ON shift_swap_roster_receipts(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_swap_recovery_user ON shift_swap_recovery(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_swap_roster_date ON shift_swap_roster(shift_date,user_id);
CREATE INDEX IF NOT EXISTS idx_swap_consents_user ON shift_swap_consents(user_id,id DESC);
CREATE INDEX IF NOT EXISTS idx_swap_roster_consents_user ON shift_swap_roster_consents(user_id,id DESC);
CREATE INDEX IF NOT EXISTS idx_swap_requests_owner ON shift_swap_requests(owner_id,status);
CREATE INDEX IF NOT EXISTS idx_swap_proposals_request ON shift_swap_proposals(request_id,status);
CREATE INDEX IF NOT EXISTS idx_swap_proposals_user ON shift_swap_proposals(proposer_id,status);
-- v2: negotiated packages. v1 rows remain readable; no destructive migration.
CREATE TABLE IF NOT EXISTS shift_swap_contact_consents (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 choice TEXT NOT NULL CHECK(choice IN ('accept','revoke')),
 version TEXT NOT NULL, policy_hash TEXT NOT NULL, policy_text TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shift_swap_threads (
 id TEXT PRIMARY KEY,
 a_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 b_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 offer_id TEXT REFERENCES shift_swap_requests(id) ON DELETE SET NULL,
 origin TEXT NOT NULL CHECK(origin IN ('board','roster','direct')),
 revision INTEGER NOT NULL CHECK(revision>=1),
 author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 status TEXT NOT NULL CHECK(status IN ('pending','agreed','approved','completed','rejected','cancelled','refused')),
 exchanges_json TEXT NOT NULL CHECK(json_valid(exchanges_json)),
 cc_allowed INTEGER NOT NULL DEFAULT 0 CHECK(cc_allowed IN (0,1)),
 mail_sent INTEGER NOT NULL DEFAULT 0 CHECK(mail_sent IN (0,1)),
 outcome_a TEXT CHECK(outcome_a IN ('yes','no')),
 outcome_b TEXT CHECK(outcome_b IN ('yes','no')),
 confirm_a TEXT CHECK(confirm_a IS NULL OR json_valid(confirm_a)),
 confirm_b TEXT CHECK(confirm_b IS NULL OR json_valid(confirm_b)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(a_id<>b_id AND author_id IN (a_id,b_id) AND sender_id IN (a_id,b_id))
);
CREATE TABLE IF NOT EXISTS shift_swap_thread_revisions (
 thread_id TEXT NOT NULL REFERENCES shift_swap_threads(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL CHECK(revision>=1),
 author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 operation_id TEXT NOT NULL UNIQUE,
 input_hash TEXT NOT NULL,
 exchanges_json TEXT NOT NULL CHECK(json_valid(exchanges_json)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(thread_id,revision)
);
CREATE TABLE IF NOT EXISTS shift_swap_thread_events (
 id INTEGER PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES shift_swap_threads(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 event_type TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS shift_swap_thread_reads (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 event_id INTEGER NOT NULL REFERENCES shift_swap_thread_events(id) ON DELETE CASCADE,
 PRIMARY KEY(user_id,event_id)
);
CREATE INDEX IF NOT EXISTS idx_swap_threads_a ON shift_swap_threads(a_id,status);
CREATE INDEX IF NOT EXISTS idx_swap_threads_b ON shift_swap_threads(b_id,status);
CREATE INDEX IF NOT EXISTS idx_swap_threads_offer ON shift_swap_threads(offer_id,status);
CREATE INDEX IF NOT EXISTS idx_swap_thread_events_thread ON shift_swap_thread_events(thread_id,id);
CREATE INDEX IF NOT EXISTS idx_swap_contact_user ON shift_swap_contact_consents(user_id,id DESC);
`;
