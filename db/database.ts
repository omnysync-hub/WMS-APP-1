import * as SQLite from "expo-sqlite";
import { FULL_SCHEMA } from "@/db/schema";
import { useSyncStore } from "@/store/syncStore";

const DB_NAME = "workman_companion.db";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function openAndMigrate(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync(FULL_SCHEMA);
  const columns = await db.getAllAsync<{ name: string }>("PRAGMA table_info(pending_mutations)");
  if (!columns.some((column) => column.name === "ownerId")) {
    await db.execAsync("ALTER TABLE pending_mutations ADD COLUMN ownerId TEXT");
    // Old rows have no trustworthy owner. Dropping them is safer than
    // replaying field mutations under whichever employee signs in next.
    await db.execAsync("DELETE FROM pending_mutations WHERE ownerId IS NULL");
    await db.execAsync(
      "CREATE INDEX IF NOT EXISTS idx_pending_mutations_owner_created ON pending_mutations(ownerId, createdAt)"
    );
  }
  if (!columns.some((column) => column.name === "nextAttemptAt")) {
    // Exponential-backoff gate for the offline queue drain (syncService).
    await db.execAsync(
      "ALTER TABLE pending_mutations ADD COLUMN nextAttemptAt INTEGER DEFAULT 0"
    );
  }
  if (!columns.some((column) => column.name === "idempotencyKey")) {
    // Audit C1: the Idempotency-Key minted for the original submit is
    // stored on the queued row so a drain replay reuses the SAME key
    // and the ERP dedupes instead of double-applying the action.
    await db.execAsync(
      "ALTER TABLE pending_mutations ADD COLUMN idempotencyKey TEXT"
    );
  }
  if (!columns.some((column) => column.name === "deadLetter")) {
    // Audit F2: rows the server definitively rejected (4xx) are parked
    // as dead letters — kept for the failed-sync surface, never
    // silently deleted and never replayed.
    await db.execAsync(
      "ALTER TABLE pending_mutations ADD COLUMN deadLetter INTEGER DEFAULT 0"
    );
  }
  return db;
}

export function getDatabase() {
  if (!dbPromise) {
    dbPromise = (async () => {
      try {
        return await openAndMigrate();
      } catch {
        // Hardening A2: a transient open failure (storage pressure, a
        // half-finished WAL checkpoint after a hard power-off) gets ONE
        // immediate retry before anything drastic happens.
        try {
          return await openAndMigrate();
        } catch {
          // Bounded self-heal: the DB holds only a job CACHE and the
          // offline QUEUE — the ERP is the source of truth for jobs, and
          // a corrupt file otherwise bricks the app until the user clears
          // app data by hand. Delete + recreate exactly once, and flag
          // the recovery on the sync store so the loss of any unsent
          // queue rows is surfaced on the dashboard, never silent.
          await SQLite.deleteDatabaseAsync(DB_NAME).catch(() => {});
          const fresh = await openAndMigrate();
          useSyncStore.getState().setDbRecovered(true);
          return fresh;
        }
      }
    })();
    // Hardening A2: NEVER cache a rejected promise for the process
    // lifetime — the old code assigned dbPromise once, so a single failed
    // open poisoned every later getDatabase() call until the app was
    // force-killed. Reset on rejection so the next caller retries.
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

export async function initDatabase() {
  return getDatabase();
}
