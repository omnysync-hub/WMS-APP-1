import * as SQLite from "expo-sqlite";
import { FULL_SCHEMA } from "@/db/schema";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDatabase() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("workman_companion.db");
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
    })();
  }
  return dbPromise;
}

export async function initDatabase() {
  return getDatabase();
}
