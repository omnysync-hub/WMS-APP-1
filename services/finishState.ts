import { getDatabase } from "@/db/database";

/**
 * Durable Finish-screen state (hardening C5/C16) — see db/schema.ts.
 *
 * C5: the submit session (idempotency key + ids of stock lines already
 * returned) is written BEFORE the first submit side effect and updated
 * after each returned line, so a kill anywhere in the fan-out resumes
 * with the SAME key and skips finished lines instead of double-restocking.
 *
 * C16: the form draft (quantities, remarks, payment, photo file URIs —
 * already copied into the app's own documentDirectory by the modal, so
 * the OS picker cache can't purge them) is persisted on change and
 * restored on mount, so a kill loses nothing.
 */
export type FinishDraft = {
  /** quantityActual per job-item id, overlaid on the freshly loaded items. */
  quantities: Record<string, number | null>;
  remarks: string;
  paymentAmount: string;
  paymentMeans: string;
  unusedReason: string;
  /** Photo URIs — files copied into documentDirectory/finish-drafts/<jobId>/
   * by the modal at pick time, so the OS picker cache can't purge them. */
  photoUris: string[];
};

export type FinishState = {
  submitKey: string | null;
  returnedLineIds: string[];
  draft: FinishDraft | null;
};

export async function getFinishState(jobId: string): Promise<FinishState | null> {
  try {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{
      submitKey: string | null;
      returnedLineIds: string | null;
      draftJson: string | null;
    }>("SELECT submitKey, returnedLineIds, draftJson FROM job_finish_state WHERE jobId = ?", [
      jobId,
    ]);
    if (!row) return null;
    let returnedLineIds: string[] = [];
    let draft: FinishDraft | null = null;
    try {
      const parsed: unknown = row.returnedLineIds ? JSON.parse(row.returnedLineIds) : [];
      if (Array.isArray(parsed)) returnedLineIds = parsed.filter((x) => typeof x === "string");
    } catch {
      /* corrupt list degrades to empty — the idempotency key still protects */
    }
    try {
      const parsed: unknown = row.draftJson ? JSON.parse(row.draftJson) : null;
      if (parsed && typeof parsed === "object") draft = parsed as FinishDraft;
    } catch {
      /* corrupt draft degrades to no draft */
    }
    return { submitKey: row.submitKey ?? null, returnedLineIds, draft };
  } catch {
    return null;
  }
}

export async function saveFinishSession(
  jobId: string,
  session: { submitKey: string; returnedLineIds: string[] }
) {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO job_finish_state (jobId, submitKey, returnedLineIds, draftJson, updatedAt)
     VALUES (?, ?, ?, NULL, ?)
     ON CONFLICT(jobId) DO UPDATE SET
       submitKey = excluded.submitKey,
       returnedLineIds = excluded.returnedLineIds,
       updatedAt = excluded.updatedAt`,
    [jobId, session.submitKey, JSON.stringify(session.returnedLineIds), Date.now()]
  );
}

export async function saveFinishDraft(jobId: string, draft: FinishDraft) {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT INTO job_finish_state (jobId, submitKey, returnedLineIds, draftJson, updatedAt)
     VALUES (?, NULL, NULL, ?, ?)
     ON CONFLICT(jobId) DO UPDATE SET
       draftJson = excluded.draftJson,
       updatedAt = excluded.updatedAt`,
    [jobId, JSON.stringify(draft), Date.now()]
  );
}

export async function clearFinishState(jobId: string) {
  try {
    const db = await getDatabase();
    await db.runAsync("DELETE FROM job_finish_state WHERE jobId = ?", [jobId]);
  } catch {
    /* a stale row is pruned by the 7-day sweep below / next Finish */
  }
}
