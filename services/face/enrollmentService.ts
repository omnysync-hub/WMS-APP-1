import { api } from "@/services/api";
import { cacheEnrollmentEmbedding, getCachedEnrollmentEmbedding } from "@/services/face/embeddingCache";
import { cosineSimilarity } from "@/services/face/math";
import { FACE_THRESHOLDS } from "@/services/face/thresholds";

/**
 * True when the server already holds THIS embedding. Used after an
 * ambiguous save failure (timeout / network / 5xx, or a locked 403 on a
 * retry after an earlier attempt actually landed): the POST may have
 * succeeded server-side, and inviting a re-shoot would hit the
 * re-registration lock. Comparing the stored vector — not just
 * "faceEnrolled" — keeps a re-enrollment whose save truly failed from
 * being reported as success against the OLD template.
 */
async function serverHoldsEmbedding(
  employeeId: string,
  embedding: number[]
): Promise<boolean> {
  const { data } = await api.getEnrollmentStatus(employeeId, true);
  const stored = data?.embedding;
  if (!Array.isArray(stored) || stored.length !== FACE_THRESHOLDS.embeddingDim) {
    return false;
  }
  return cosineSimilarity(stored as number[], embedding) >= 0.999;
}

export async function enrollFaceEmbedding(opts: {
  employeeId: string;
  embedding: number[];
  actorName?: string;
  actorRole?: string;
}) {
  if (opts.embedding.length !== FACE_THRESHOLDS.embeddingDim) {
    throw new Error(`Embedding must be ${FACE_THRESHOLDS.embeddingDim}-d`);
  }
  let data: unknown;
  try {
    ({ data } = await api.enrollFace(opts.employeeId, {
      embedding: opts.embedding,
      enrolledAt: new Date().toISOString(),
      actorName: opts.actorName,
      actorRole: opts.actorRole,
      actorId: opts.employeeId,
    }));
  } catch (e) {
    // Outcome unknown or refused — check whether this exact template is
    // already saved before reporting failure. If it is, this was a
    // success with a lost response, not a failed enrollment.
    const recovered = await serverHoldsEmbedding(
      opts.employeeId,
      opts.embedding
    ).catch(() => false);
    if (!recovered) throw e;
    console.warn("[face] enrollment save recovered via status check");
    data = { success: true, recovered: true };
  }
  // Server-saved = success. The on-device cache is best-effort (it also
  // swallows its own persistence errors); a cache failure must never
  // flip this into "Couldn't save" and trap the user behind the
  // re-registration lock.
  await cacheEnrollmentEmbedding(opts.employeeId, opts.embedding).catch(
    (e: unknown) => console.warn("[face] embedding cache failed:", e)
  );
  return data;
}

export async function fetchEnrollmentStatus(employeeId: string) {
  const { data } = await api.getEnrollmentStatus(employeeId, false);
  return data as {
    faceEnrolled: boolean;
    hasEmbedding: boolean;
    enrollmentCount?: number;
    enrolledAt?: string;
    /** ERP GET /enrollment returns this; attendance screen uses it to offer re-registration. */
    allowFaceReenrollment?: boolean;
  };
}

/** Hydrate on-device embedding cache for check-in (self + includeEmbedding). */
export async function hydrateEnrollmentEmbedding(employeeId: string) {
  const cached = await getCachedEnrollmentEmbedding(employeeId);
  if (cached) return cached;

  const { data } = await api.getEnrollmentStatus(employeeId, true);
  if (Array.isArray(data?.embedding) && data.embedding.length === FACE_THRESHOLDS.embeddingDim) {
    // Best-effort: return the downloaded template even if caching it
    // on-device fails — check-in must not fail over a cache write.
    await cacheEnrollmentEmbedding(employeeId, data.embedding).catch(
      (e: unknown) => console.warn("[face] embedding cache failed:", e)
    );
    return data.embedding as number[];
  }
  return null;
}
