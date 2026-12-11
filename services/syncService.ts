import { getDatabase } from "@/db/database";
import { apiClient } from "@/services/api";
import { getCachedEmployeeId, setCachedEmployeeId } from "@/services/sessionToken";
import { useSyncStore } from "@/store/syncStore";
import {
  isTelemetryEndpoint,
  telemetryRowsToDrop,
  MAX_QUEUED_TELEMETRY_ROWS,
  TELEMETRY_MAX_RETRIES,
} from "@/services/telemetryQueuePolicy";
import * as SecureStore from "expo-secure-store";
import axios from "axios";

function uuid() {
  return `mut_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function getCurrentOwnerId(): Promise<string | null> {
  // Hardening B15: the employee id is cached in memory by the auth store
  // (sessionToken) — the old code did a SecureStore read + JSON.parse on
  // EVERY enqueue and EVERY count, and keystore reads are among the
  // slowest calls on low-end Android. SecureStore is only the cold path.
  const cached = getCachedEmployeeId();
  if (cached) return cached;
  const raw = await SecureStore.getItemAsync("wms_employee");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { id?: unknown };
    const id = typeof parsed.id === "string" && parsed.id ? parsed.id : null;
    if (id) setCachedEmployeeId(id);
    return id;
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
  let replaced = false;
  if (input.idempotencyKey) {
    // Hardening C5: a second enqueue with the same key for the same
    // owner is the same logical action submitted twice (e.g. the app was
    // killed and relaunched mid-submit, or a double-tap raced the first
    // queue write). Replace the pending row instead of queueing a
    // duplicate that would replay the action twice.
    const existing = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM pending_mutations
       WHERE ownerId = ? AND idempotencyKey = ? AND COALESCE(deadLetter, 0) = 0
       LIMIT 1`,
      [ownerId, input.idempotencyKey]
    );
    if (existing) {
      await db.runAsync(`DELETE FROM pending_mutations WHERE id = ?`, [existing.id]);
      replaced = true;
    }
  }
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
  // Hardening B15: keep the badge count incrementally instead of a full
  // COUNT query per enqueue; the drain recomputes exact counts anyway.
  if (!replaced) {
    const state = useSyncStore.getState();
    state.setPendingCount(state.pendingCount + 1);
  }

  // Offline-mapping fix (2026-12-11): queued telemetry is the offline
  // route and is KEPT for backfill sync — but bounded. Beyond the cap
  // the oldest rows drop so days offline cannot grow the queue (or the
  // eventual upload) without limit on a cheap phone.
  if (isTelemetryEndpoint(input.endpoint)) {
    const countRow = await db.getFirstAsync<{ c: number }>(
      `SELECT COUNT(*) as c FROM pending_mutations
       WHERE ownerId = ? AND endpoint LIKE '%/api/mobile/telemetry%'
         AND COALESCE(deadLetter, 0) = 0`,
      [ownerId]
    );
    if ((countRow?.c ?? 0) > MAX_QUEUED_TELEMETRY_ROWS) {
      const rows = await db.getAllAsync<{ id: string }>(
        `SELECT id FROM pending_mutations
         WHERE ownerId = ? AND endpoint LIKE '%/api/mobile/telemetry%'
           AND COALESCE(deadLetter, 0) = 0
         ORDER BY createdAt ASC, rowid ASC`,
        [ownerId]
      );
      const dropIds = telemetryRowsToDrop(rows.map((r) => r.id));
      for (const id of dropIds) {
        await db.runAsync(`DELETE FROM pending_mutations WHERE id = ?`, [id]);
      }
      if (dropIds.length > 0) {
        useSyncStore.getState().setPendingCount(await getPendingCount());
      }
    }
  }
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

    // Offline-mapping fix (2026-12-11): queued telemetry is NO LONGER
    // compacted to the newest ping. The ERP now stores pings at their
    // capture time and accepts batches, so the whole offline backlog
    // replays as the route it actually was (client: "offline mapping
    // nahi arhi — coordinates tu dee"). The queue stays bounded at
    // enqueue time (MAX_QUEUED_TELEMETRY_ROWS, oldest-drop); drain
    // order is FIFO by createdAt with rowid tiebreak (hardening C13),
    // so backfill lands chronologically and the ERP dedupes replays.

    const landedAcceptJobIds: string[] = [];
    const landedAcceptRequestIds: string[] = [];
    const deadLetteredAccepts: Array<{
      jobId?: string;
      requestId?: string;
    }> = [];
    const noteAcceptOutcome = (
      row: PendingRow,
      payload: Record<string, unknown> | null,
      outcome: "landed" | "dead"
    ) => {
      const jobIds: string[] = [];
      let requestId: string | undefined;
      if (payload?.action === "accept") {
        const m = row.endpoint.match(/\/api\/jobs\/([^/?]+)/);
        if (m) jobIds.push(decodeURIComponent(m[1]));
      } else if (payload?.action === "batch_accept" && Array.isArray(payload.jobIds)) {
        for (const id of payload.jobIds) {
          if (typeof id === "string" && id) jobIds.push(id);
        }
      } else if (
        payload?.actionStatus === "accepted" &&
        row.endpoint.includes("/api/mobile/requests/")
      ) {
        const m = row.endpoint.match(
          /\/api\/mobile\/requests\/([^/?]+)\/respond/
        );
        if (m) requestId = decodeURIComponent(m[1]);
      }
      if (outcome === "landed") {
        landedAcceptJobIds.push(...jobIds);
        if (requestId) landedAcceptRequestIds.push(requestId);
      } else {
        for (const jobId of jobIds) deadLetteredAccepts.push({ jobId });
        if (requestId) deadLetteredAccepts.push({ requestId });
      }
    };

    // Drain in passes until nothing due remains — a single capped batch
    // used to leave the rest of the queue waiting for the next NetInfo /
    // AppState trigger, which is why sync appeared to take forever.
    for (let pass = 0; pass < DRAIN_MAX_PASSES; pass++) {
      const rows = await db.getAllAsync<PendingRow>(
        `SELECT * FROM pending_mutations
         WHERE ownerId = ? AND COALESCE(deadLetter, 0) = 0 AND COALESCE(nextAttemptAt, 0) <= ?
         ORDER BY createdAt ASC, rowid ASC LIMIT ${DRAIN_BATCH}`,
        [ownerId, Date.now()]
      );
      if (rows.length === 0) break;

      let progressed = false;
      let stopPass = false;

      // Hardening B15: row outcomes are collected and written back in ONE
      // transaction per pass instead of a separate write (and fsync) per
      // row. If the app is killed before the batch lands, the rows simply
      // replay on the next drain — safe because work replays carry their
      // original Idempotency-Key (audit C1) and telemetry replays dedupe server-side by capture time + coordinates.
      const succeededIds: string[] = [];
      const dropIds: string[] = [];
      const deadLetterIds: string[] = [];
      const backoffUpdates: Array<{ id: string; retryCount: number; nextAttemptAt: number }> = [];

      for (const row of rows) {
        const isTelemetry = row.endpoint.includes("/api/mobile/telemetry");
        let payload: Record<string, unknown>;
        try {
          const parsed: unknown = JSON.parse(row.payloadJson);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("Queued payload is not an object");
          }
          payload = parsed as Record<string, unknown>;
        } catch {
          // Hardening A3: an unparseable payload can NEVER succeed, but
          // the old code let JSON.parse throw into the transient path —
          // the row was backed off and retried forever at the head of
          // the FIFO, silently blocking every real action queued behind
          // it for the rest of the shift. Park it like a definitive
          // rejection: dead-letter for work (visible on the failed-sync
          // surface), drop for telemetry (a corrupt ping row can never succeed).
          if (isTelemetry) dropIds.push(row.id);
          else deadLetterIds.push(row.id);
          progressed = true;
          continue;
        }
        try {
          // Attendance is proof-of-presence and must never be backdated or have
          // its capture time rewritten. Remove legacy queued punches safely.
          if (row.endpoint.includes("/api/attendance")) {
            dropIds.push(row.id);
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

          // Audit P8: a completion queued offline carries the LOCAL photo
          // URIs under completionDetails.photoUris (the submit had no
          // network to upload them). Upload the files now and swap in
          // the stored URLs before replaying — `photos` only ever leaves
          // the device as server URLs (or legacy data URLs from old
          // queued rows). An upload failure throws and lands in the
          // transient-retry path below, so the row (and its photos) is
          // retried, never dropped.
          const details = payload.completionDetails as
            | Record<string, unknown>
            | undefined;
          if (
            details &&
            Array.isArray(details.photoUris) &&
            details.photoUris.length > 0
          ) {
            const { uploadJobPhoto } = await import("@/services/jobsService");
            const urls: string[] = [];
            for (const uri of details.photoUris) {
              if (typeof uri === "string") urls.push(await uploadJobPhoto(uri));
            }
            const nextDetails: Record<string, unknown> = {
              ...details,
              photos: urls,
            };
            delete nextDetails.photoUris;
            payload = { ...payload, completionDetails: nextDetails };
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
          succeededIds.push(row.id);
          noteAcceptOutcome(row, payload, "landed");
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
            // and office can act. Telemetry pings keep
            // the old drop behaviour.
            if (isTelemetry) {
              dropIds.push(row.id);
            } else {
              deadLetterIds.push(row.id);
              noteAcceptOutcome(row, payload, "dead");
            }
            progressed = true;
            continue;
          }
          if (isTelemetry && row.retryCount >= TELEMETRY_MAX_RETRIES) {
            dropIds.push(row.id);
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
          // Telemetry backoff caps at 5 minutes like work mutations: the
          // backlog is the offline route now, not disposable noise, so a
          // flaky reconnect gets ~an hour of chances (TELEMETRY_MAX_RETRIES)
          // instead of being dropped inside a minute.
          const backoffMs = Math.min(2 ** nextRetryCount * 1000, 300_000);
          backoffUpdates.push({
            id: row.id,
            retryCount: nextRetryCount,
            nextAttemptAt: Date.now() + backoffMs,
          });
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

      if (succeededIds.length || dropIds.length || deadLetterIds.length || backoffUpdates.length) {
        await db.withTransactionAsync(async () => {
          for (const id of [...succeededIds, ...dropIds]) {
            await db.runAsync(`DELETE FROM pending_mutations WHERE id = ?`, [id]);
          }
          for (const id of deadLetterIds) {
            await db.runAsync(
              `UPDATE pending_mutations SET deadLetter = 1 WHERE id = ?`,
              [id]
            );
          }
          for (const update of backoffUpdates) {
            await db.runAsync(
              `UPDATE pending_mutations SET retryCount = ?, nextAttemptAt = ? WHERE id = ?`,
              [update.retryCount, update.nextAttemptAt, update.id]
            );
          }
        });
      }

      if (stopPass || !progressed) break;
    }

    setPendingCount(await getPendingCount());
    setFailedCount(await getFailedCount());
    setLastSyncedAt(Date.now());

    // Job-accept honesty: a queued accept that LANDED is now confirmed
    // (mark + dispatch auto-response); one that DEAD-LETTERED was
    // definitively rejected, so un-mark it, restore the cache and let
    // the watcher re-ring if the job is still this technician's.
    // Dynamic imports: syncService must not statically cycle with the
    // alert/watcher modules.
    if (
      landedAcceptJobIds.length > 0 ||
      landedAcceptRequestIds.length > 0 ||
      deadLetteredAccepts.length > 0
    ) {
      try {
        const { markJobAsAccepted, rollbackJobAccept, recheckDispatchRing } =
          await import("@/services/jobAssignmentAlert");
        for (const jobId of landedAcceptJobIds) {
          await markJobAsAccepted(jobId, undefined, ownerId);
        }
        for (const requestId of landedAcceptRequestIds) {
          await markJobAsAccepted(undefined, requestId, ownerId);
        }
        for (const dead of deadLetteredAccepts) {
          await rollbackJobAccept(dead.jobId, dead.requestId);
        }
        if (deadLetteredAccepts.length > 0) {
          await recheckDispatchRing(ownerId);
        }
      } catch (hookErr) {
        console.warn("[sync] accept outcome hook failed", hookErr);
      }
    }
  } catch (error) {
    // Hardening A2: every caller fires this with `void` (AppState, NetInfo,
    // apiRequest) — a rejection escaping the old try/finally became an
    // unhandled rejection on every drain failure. The queue is durable;
    // the next trigger retries. Swallow + log, never crash the caller.
    if (__DEV__) {
      console.warn("[sync] queue drain failed", error);
    }
  } finally {
    setSyncing(false);
  }
}

export async function clearOfflineUserData() {
  const db = await getDatabase();
  await db.execAsync("DELETE FROM pending_mutations; DELETE FROM local_jobs;");
  useSyncStore.getState().setPendingCount(0);
  useSyncStore.getState().setFailedCount(0);
  useSyncStore.getState().setJobsCacheServedAt(null);
}

/** Batch cache write: every row in ONE transaction. */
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
    // Hardening C10: the cache was append-only for the life of the
    // install — months of completed jobs accumulated and were served as
    // the offline fallback. Prune anything not refreshed within 7 days
    // (a live fetch refreshes every current job's row, so only genuinely
    // stale jobs are dropped).
    await db.runAsync(`DELETE FROM local_jobs WHERE updatedAt < ?`, [
      now - 7 * 24 * 3_600_000,
    ]);
  });
}
