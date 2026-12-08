import { getDatabase } from "@/db/database";
import { apiClient } from "@/services/api";
import { useSyncStore } from "@/store/syncStore";
import * as SecureStore from "expo-secure-store";
import axios from "axios";

function uuid() {
  return `mut_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function getCurrentOwnerId(): Promise<string | null> {
  const raw = await SecureStore.getItemAsync("wms_employee");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { id?: unknown };
    return typeof parsed.id === "string" && parsed.id ? parsed.id : null;
  } catch {
    return null;
  }
}

export async function enqueueMutation(input: {
  endpoint: string;
  method: string;
  payload: unknown;
  /** Audit C1: minted by the caller per logical action; stored so the
   * drain replay sends the SAME Idempotency-Key the original submit used. */
  idempotencyKey?: string;
}) {
  const ownerId = await getCurrentOwnerId();
  if (!ownerId) throw new Error("Sign in before saving an offline action.");
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO pending_mutations (id, ownerId, endpoint, method, payloadJson, createdAt, retryCount, idempotencyKey)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    [
      uuid(),
      ownerId,
      input.endpoint,
      input.method,
      JSON.stringify(input.payload),
      Date.now(),
      input.idempotencyKey ?? null,
    ]
  );
  const count = await getPendingCount();
  useSyncStore.getState().setPendingCount(count);
}

export async function getPendingCount() {
  const ownerId = await getCurrentOwnerId();
  if (!ownerId) return 0;
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) as c FROM pending_mutations WHERE ownerId = ? AND COALESCE(deadLetter, 0) = 0`,
    [ownerId]
  );
  return row?.c ?? 0;
}

/** Audit F2: dead-lettered mutations (server definitively rejected them). */
export async function getFailedCount() {
  const ownerId = await getCurrentOwnerId();
  if (!ownerId) return 0;
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) as c FROM pending_mutations WHERE ownerId = ? AND COALESCE(deadLetter, 0) = 1`,
    [ownerId]
  );
  return row?.c ?? 0;
}

type PendingRow = {
  id: string;
  endpoint: string;
  method: string;
  payloadJson: string;
  retryCount: number;
  nextAttemptAt: number | null;
  idempotencyKey: string | null;
};

const DRAIN_BATCH = 50;
/** Safety cap so a pathological queue can never loop a drain forever. */
const DRAIN_MAX_PASSES = 20;

export async function processSyncQueue() {
  const { isSyncing, setSyncing, setPendingCount, setFailedCount, setLastSyncedAt } =
    useSyncStore.getState();
  if (isSyncing) return;

  setSyncing(true);
  try {
    const ownerId = await getCurrentOwnerId();
    if (!ownerId) return;
    const db = await getDatabase();

    // Telemetry compaction: the ERP stamps each ping with its RECEIPT time
    // (it ignores the client timestamp), so replaying a backlog of queued
    // pings would only write a burst of stale positions stamped "now".
    // Only the newest queued ping per employee carries useful information —
    // drop the superseded ones so a day offline doesn't turn into hundreds
    // of sequential uploads blocking real work mutations behind them.
    await db.runAsync(
      `DELETE FROM pending_mutations
       WHERE ownerId = ? AND endpoint LIKE '%/api/mobile/telemetry%'
         AND id NOT IN (
           SELECT id FROM pending_mutations
           WHERE ownerId = ? AND endpoint LIKE '%/api/mobile/telemetry%'
           ORDER BY createdAt DESC LIMIT 1
         )`,
      [ownerId, ownerId]
    );

    // Drain in passes until nothing due remains — a single capped batch
    // used to leave the rest of the queue waiting for the next NetInfo /
    // AppState trigger, which is why sync appeared to take forever.
    for (let pass = 0; pass < DRAIN_MAX_PASSES; pass++) {
      const rows = await db.getAllAsync<PendingRow>(
        `SELECT * FROM pending_mutations
         WHERE ownerId = ? AND COALESCE(deadLetter, 0) = 0 AND COALESCE(nextAttemptAt, 0) <= ?
         ORDER BY createdAt ASC LIMIT ${DRAIN_BATCH}`,
        [ownerId, Date.now()]
      );
      if (rows.length === 0) break;

      let progressed = false;
      let stopPass = false;

      for (const row of rows) {
        const isTelemetry = row.endpoint.includes("/api/mobile/telemetry");
        try {
          let payload = JSON.parse(row.payloadJson) as Record<string, unknown>;

          // Attendance is proof-of-presence and must never be backdated or have
          // its capture time rewritten. Remove legacy queued punches safely.
          if (row.endpoint.includes("/api/attendance")) {
            await db.runAsync(`DELETE FROM pending_mutations WHERE id = ?`, [row.id]);
            progressed = true;
            continue;
          }

          if (isTelemetry) {
            payload = {
              ...payload,
              source:
                typeof payload.source === "string" && payload.source.includes("offline")
                  ? payload.source
                  : "mobile_gps_offline",
            };
          }

          await apiClient.request({
            url: row.endpoint,
            method: row.method.toLowerCase(),
            data: payload,
            // Audit C1: replay with the SAME Idempotency-Key the original
            // submit used, so the ERP replays/dedupes instead of applying
            // the action a second time.
            headers: row.idempotencyKey
              ? { "Idempotency-Key": row.idempotencyKey }
              : undefined,
            validateStatus: (s) => s >= 200 && s < 300,
          });
          await db.runAsync(`DELETE FROM pending_mutations WHERE id = ?`, [row.id]);
          progressed = true;
        } catch (error) {
          const status = axios.isAxiosError(error) ? error.response?.status : undefined;
          if (status === 401) {
            stopPass = true;
            break;
          }
          // Audit C2: a 409 IDEMPOTENCY_IN_PROGRESS means the original
          // request is still being processed server-side — the replay must
          // be parked and retried shortly, NOT dropped as a hopeless 4xx.
          const errorCode = axios.isAxiosError(error)
            ? (error.response?.data as { code?: unknown } | undefined)?.code
            : undefined;
          const idempotencyInProgress =
            status === 409 && errorCode === "IDEMPOTENCY_IN_PROGRESS";
          if (
            !idempotencyInProgress &&
            status &&
            status >= 400 &&
            status < 500 &&
            status !== 408 &&
            status !== 429
          ) {
            // Definitive rejection (validation/permission/not-found):
            // retrying can never succeed. Audit F2 — work mutations are
            // NEVER silently deleted: they move to the dead-letter state
            // and are counted on the failed-sync surface so the technician
            // and office can act. Telemetry pings are disposable and keep
            // the old drop behaviour.
            if (isTelemetry) {
              await db.runAsync(`DELETE FROM pending_mutations WHERE id = ?`, [row.id]);
            } else {
              await db.runAsync(
                `UPDATE pending_mutations SET deadLetter = 1 WHERE id = ?`,
                [row.id]
              );
            }
            progressed = true;
            continue;
          }
          if (isTelemetry && row.retryCount >= 4) {
            await db.runAsync(`DELETE FROM pending_mutations WHERE id = ?`, [row.id]);
            progressed = true;
            continue;
          }
          // Transient failure (network, 5xx, 408/429, idempotency 409):
          // bump the retry count and park the row behind a capped
          // exponential backoff so the drain doesn't hammer a dead network
          // on every trigger. Audit F2 — work mutations are no longer
          // deleted at a retry ceiling: they keep retrying on each drain
          // trigger with the backoff capped at 5 minutes.
          const nextRetryCount = row.retryCount + 1;
          const backoffMs = isTelemetry
            ? Math.min(2 ** nextRetryCount, 32) * 1000
            : Math.min(2 ** nextRetryCount * 1000, 300_000);
          await db.runAsync(
            `UPDATE pending_mutations SET retryCount = ?, nextAttemptAt = ? WHERE id = ?`,
            [nextRetryCount, Date.now() + backoffMs, row.id]
          );
          progressed = true;
          // A parked telemetry ping must not hold up real work behind it.
          // Job/work mutations keep strict FIFO: stop the pass so a later
          // action can never overtake an earlier failed one for the same job.
          if (!isTelemetry) {
            stopPass = true;
            break;
          }
        }
      }

      if (stopPass || !progressed) break;
    }

    setPendingCount(await getPendingCount());
    setFailedCount(await getFailedCount());
    setLastSyncedAt(Date.now());
  } finally {
    setSyncing(false);
  }
}

export async function clearOfflineUserData() {
  const db = await getDatabase();
  await db.execAsync("DELETE FROM pending_mutations; DELETE FROM local_jobs;");
  useSyncStore.getState().setPendingCount(0);
  useSyncStore.getState().setFailedCount(0);
}

export async function cacheJob(job: {
  id: string;
  jobNumber: string;
  status: string;
  customerJson: string;
  itemsJson: string;
}) {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT OR REPLACE INTO local_jobs (id, jobNumber, status, customerJson, itemsJson, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [job.id, job.jobNumber, job.status, job.customerJson, job.itemsJson, Date.now()]
  );
}

/** Batch variant of cacheJob: writes every row in ONE transaction. */
export async function cacheJobs(
  jobs: Array<{
    id: string;
    jobNumber: string;
    status: string;
    customerJson: string;
    itemsJson: string;
  }>
) {
  if (jobs.length === 0) return;
  const db = await getDatabase();
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    for (const job of jobs) {
      await db.runAsync(
        `INSERT OR REPLACE INTO local_jobs (id, jobNumber, status, customerJson, itemsJson, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [job.id, job.jobNumber, job.status, job.customerJson, job.itemsJson, now]
      );
    }
  });
}
