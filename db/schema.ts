/** SQLite DDL — applied by db/database.ts */
export const LOCAL_JOBS_DDL = `
CREATE TABLE IF NOT EXISTS local_jobs (
  id TEXT PRIMARY KEY,
  jobNumber TEXT NOT NULL,
  status TEXT NOT NULL,
  customerJson TEXT NOT NULL,
  itemsJson TEXT NOT NULL,
  updatedAt INTEGER NOT NULL
);
`;

export const PENDING_MUTATIONS_DDL = `
CREATE TABLE IF NOT EXISTS pending_mutations (
  id TEXT PRIMARY KEY,
  ownerId TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  payloadJson TEXT NOT NULL,
  createdAt INTEGER NOT NULL,
  retryCount INTEGER DEFAULT 0,
  nextAttemptAt INTEGER DEFAULT 0,
  idempotencyKey TEXT,
  deadLetter INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pending_mutations_owner_created
  ON pending_mutations(ownerId, createdAt);
`;

/**
 * Hardening C5/C16: durable Finish-screen state. The Finish submit's
 * retry protection (idempotency key + already-returned line ids) and the
 * whole form draft used to live only in component refs/state — if
 * Android killed the app mid-Finish (exactly what a 2 GB phone does
 * under camera memory pressure), relaunch minted a NEW key and the
 * stock-return fan-out ran again. Persisted per job, cleared only on a
 * confirmed complete.
 */
export const JOB_FINISH_STATE_DDL = `
CREATE TABLE IF NOT EXISTS job_finish_state (
  jobId TEXT PRIMARY KEY,
  submitKey TEXT,
  returnedLineIds TEXT,
  draftJson TEXT,
  updatedAt INTEGER NOT NULL
);
`;

export const FULL_SCHEMA = `${LOCAL_JOBS_DDL}\n${PENDING_MUTATIONS_DDL}\n${JOB_FINISH_STATE_DDL}`;
