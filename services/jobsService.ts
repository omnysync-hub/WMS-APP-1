import { api, apiClient } from "@/services/api";
import { cacheJobs } from "@/services/syncService";
import * as FileSystem from "expo-file-system/legacy";
import axios from "axios";
import { funnelFetch, invalidateFunnel } from "@/services/fetchFunnel";
import type { Job } from "@/types";

/** Mint a per-action idempotency key (audit C1/F1). ≤200 chars per the ERP contract. */
export function newIdempotencyKey(scope: string): string {
  return `${scope}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

type JobsEnvelope = {
  jobs: Job[];
  unallocatedClaims: ExpenseClaimRow[];
};

/**
 * The one raw jobs-list fetch (audit P1). api.getJobs requests the ERP's
 * lite list mode (?view=mobile), which answers with a { jobs, nextCursor }
 * envelope — the Array branch stays for older cached responses. The
 * SQLite cache write happens here, inside the funnel, so it runs once per
 * actual network fetch instead of once per caller.
 */
async function fetchJobsEnvelope(technicianId: string, status?: string): Promise<JobsEnvelope> {
  const { data } = await api.getJobs(technicianId, status);
  // Hardening A5: guarantee an array — `data.jobs` from an unexpected
  // payload shape (error body, renamed field) used to flow into .map
  // calls in the cache writer and the list screens and crash the render.
  const rawJobs: unknown = Array.isArray(data) ? data : data?.jobs ?? data?.data;
  const jobs: Job[] = Array.isArray(rawJobs) ? (rawJobs as Job[]) : [];
  // Cache in the background (one batched transaction) — the list must
  // never wait on SQLite writes before it can render.
  void cacheJobs(
    jobs.map((job) => ({
      id: job.id,
      jobNumber: job.jobNumber,
      status: job.status,
      customerJson: JSON.stringify(job.customer ?? { name: job.customerName }),
      itemsJson: JSON.stringify(job.items ?? []),
    }))
  ).catch(() => {
    /* SQLite cache failure must never prevent jobs from loading */
  });
  const unallocatedClaims: ExpenseClaimRow[] =
    !Array.isArray(data) && Array.isArray(data?.unallocatedExpenseClaims)
      ? data.unallocatedExpenseClaims
      : [];
  return { jobs, unallocatedClaims };
}

/**
 * Shared, funnelled envelope: the dispatch watcher (30s poll / SSE /
 * foreground), the tab screens and the telemetry piggyback all consume
 * this one path — concurrent calls share the in-flight promise and a
 * completed fetch is reused for ~45s (audit P1). The app's own mutations
 * invalidate the funnel explicitly (see transitionJob & friends below).
 */
function jobsEnvelopeShared(technicianId: string, status?: string): Promise<JobsEnvelope> {
  return funnelFetch(`jobs:${technicianId}:${status ?? ""}`, () =>
    fetchJobsEnvelope(technicianId, status)
  );
}

async function jobsFromSqliteCache(): Promise<Job[] | null> {
  try {
    const { getDatabase } = await import("@/db/database");
    const db = await getDatabase();
    // Hardening B16/C10: the fallback used to parse EVERY cached row ever
    // written (the cache was append-only) — bounded now to the same
    // 7-day freshness window cacheJobs prunes to, capped at 200 rows.
    const rows = await db.getAllAsync<{
      id: string;
      jobNumber: string;
      status: string;
      customerJson: string;
      itemsJson: string;
    }>(
      "SELECT * FROM local_jobs WHERE updatedAt > ? ORDER BY updatedAt DESC LIMIT 200",
      [Date.now() - 7 * 24 * 3_600_000]
    );
    if (rows && rows.length > 0) {
      const jobs: Job[] = [];
      for (const r of rows) {
        try {
          jobs.push({
            id: r.id,
            jobNumber: r.jobNumber,
            status: r.status as any,
            customer: JSON.parse(r.customerJson),
            items: JSON.parse(r.itemsJson),
          } as Job);
        } catch {
          // One corrupt cache row must not sink the whole fallback list.
        }
      }
      if (jobs.length > 0) {
        // Hardening C10: mark the provenance so the UI can say these are
        // saved jobs, not live ones.
        const { useSyncStore } = await import("@/store/syncStore");
        useSyncStore.getState().setJobsCacheServedAt(Date.now());
        return jobs;
      }
    }
  } catch {
    /* ignore offline fallback errors */
  }
  return null;
}

export async function fetchJobs(technicianId: string, status?: string) {
  try {
    const jobs = (await jobsEnvelopeShared(technicianId, status)).jobs;
    const { useSyncStore } = await import("@/store/syncStore");
    if (useSyncStore.getState().jobsCacheServedAt != null) {
      useSyncStore.getState().setJobsCacheServedAt(null);
    }
    return jobs;
  } catch (err) {
    const cached = await jobsFromSqliteCache();
    if (cached) return cached;
    throw err;
  }
}

export type ExpenseClaimRow = NonNullable<Job["expenseClaims"]>[number];

export interface ExpenseOverview {
  jobs: Job[];
  /** Auto food/petrol claims for days the technician had NO job — the
   * ERP serves them flat (jobId NULL) next to the jobs envelope. */
  unallocatedClaims: ExpenseClaimRow[];
}

/**
 * The Expenses tab's data: the technician's jobs (whose nested
 * expenseClaims the tab reads) PLUS his unallocated claims, in one
 * request. Kept separate from fetchJobs because the cached value shape
 * differs — the tab uses its own query key.
 */
export async function fetchExpenseOverview(technicianId: string): Promise<ExpenseOverview> {
  try {
    // Same funnelled envelope as fetchJobs (P1) — the Expenses tab no
    // longer triggers a second download of the same payload.
    const envelope = await jobsEnvelopeShared(technicianId);
    return { jobs: envelope.jobs, unallocatedClaims: envelope.unallocatedClaims };
  } catch (err) {
    // Offline: fall back to the cached jobs exactly like fetchJobs —
    // unallocated claims need the server, so the list degrades to the
    // job-nested view the app has always had offline.
    const jobs = await fetchJobs(technicianId);
    return { jobs, unallocatedClaims: [] };
  }
}

export async function fetchJob(jobId: string, signal?: AbortSignal) {
  const { data } = await api.getJob(jobId, signal);
  const raw = (data?.job ?? data) as Job | null;
  if (!raw || typeof raw !== "object") {
    throw new Error("Job not found.");
  }
  // Hardening A5: the detail screen calls .find on these collections —
  // a payload where one arrives as a non-array (null, object) crashed
  // the render. Guarantee arrays at the boundary, keep everything else.
  const job = { ...raw } as Job & Record<string, unknown>;
  for (const key of [
    "items",
    "assignments",
    "discountRequests",
    "rateChangeRequests",
    "expenseClaims",
  ] as const) {
    if (!Array.isArray(job[key])) job[key] = [];
  }
  return job as Job;
}

export async function transitionJob(
  jobId: string,
  payload: Record<string, unknown>,
  idempotencyKey?: string
) {
  try {
    return await api.updateJobStatus(jobId, payload, idempotencyKey);
  } finally {
    // Our own mutation may have changed the list — never let the P1
    // funnel serve the pre-mutation payload to the next reader.
    invalidateFunnel("jobs:");
    invalidateFunnel("requests:");
  }
}

/** Server-side cap on POST /api/mobile/photos (audit P8) — mirror of the ERP's JOB_PHOTO_MAX_BYTES. */
export const MAX_JOB_PHOTO_BYTES = 2_000_000;

/**
 * Audit P8: upload ONE proof-of-work photo as a FILE (multipart) to
 * POST /api/mobile/photos and return the stored reference URL
 * ("/api/mobile/photos/<id>"). The Finish payload then carries only
 * these short URLs — no base64, no multi-MB JSON.stringify on the JS
 * thread. Deliberately NOT routed through apiRequest's offline queue:
 * an upload has no replayable JSON body. Callers handle failure —
 * network errors mean "queue the completion with the local URI" (the
 * sync drain uploads at replay time via this same function); a server
 * rejection (413/415/4xx) is definitive and must fail the submit.
 */
export async function uploadJobPhoto(uri: string): Promise<string> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) {
    throw new Error("A proof photo is missing from the device. Please retake it.");
  }
  if (typeof info.size === "number" && info.size > MAX_JOB_PHOTO_BYTES) {
    throw new Error("A photo is too large. Choose a smaller image or retake it.");
  }
  const lower = uri.toLowerCase();
  const type = lower.includes(".png")
    ? "image/png"
    : lower.includes(".webp")
      ? "image/webp"
      : "image/jpeg";
  const name =
    type === "image/png" ? "photo.png" : type === "image/webp" ? "photo.webp" : "photo.jpg";
  const form = new FormData();
  // React Native FormData file object — the runtime accepts {uri, name, type}.
  form.append("photo", { uri, name, type } as unknown as Blob);
  try {
    const { data } = await apiClient.post("/api/mobile/photos", form, {
      headers: { "Content-Type": "multipart/form-data" },
      // A 2 MB photo on a weak site connection needs more than the
      // client's default timeout.
      timeout: 60_000,
    });
    const url = (data as { url?: unknown } | null)?.url;
    if (typeof url !== "string" || !url) {
      throw new Error("Photo upload failed. Please try again.");
    }
    return url;
  } catch (err) {
    // Surface the ERP's { error } message like apiRequest does.
    if (axios.isAxiosError(err) && err.response?.data) {
      const data = err.response.data as { error?: unknown };
      if (typeof data.error === "string" && data.error.trim()) {
        throw new Error(data.error);
      }
    }
    throw err;
  }
}

/**
 * ERP PATCH action: request_rate_change — the ONLY field rate-change path.
 * Finish-screen rates are read-only (the ERP ignores rates sent with
 * completion); the office approves/rejects the proposal instead.
 */
export async function requestRateChange(
  jobId: string,
  jobItemId: string,
  proposedRate: number,
  note: string
) {
  return transitionJob(jobId, {
    action: "request_rate_change",
    jobItemId,
    proposedRate,
    note,
  });
}

export async function requestJobInventory(
  jobId: string,
  input: { technicianId: string; item: string; qtyRequested: number; productId?: string },
  idempotencyKey?: string
) {
  try {
    return await api.requestJobInventory(jobId, input, idempotencyKey);
  } finally {
    invalidateFunnel("jobs:");
  }
}

export async function returnJobStock(
  jobId: string,
  input: {
    technicianId: string;
    item: string;
    qtyReturned: number;
    jobItemId?: string;
    productId?: string;
  },
  idempotencyKey?: string
) {
  try {
    return await api.returnJobStock(jobId, input, idempotencyKey);
  } finally {
    invalidateFunnel("jobs:");
  }
}

export function isServiceProduct(p: {
  isService?: boolean;
  sku?: string;
  unit?: string;
}) {
  if (p.isService === true) return true;
  const sku = (p.sku || "").toUpperCase();
  if (
    sku.startsWith("SRV-") ||
    sku.startsWith("SVC-") ||
    sku.startsWith("SERVICE-") ||
    sku.startsWith("LABOR-") ||
    sku.startsWith("LBR-")
  ) {
    return true;
  }
  const unit = (p.unit || "").toLowerCase();
  if (["service", "visit", "job", "hr", "hour", "labor"].includes(unit)) {
    return true;
  }
  return false;
}

export function isPhysicalInventoryProduct(p: {
  isService?: boolean;
  sku?: string;
  unit?: string;
}) {
  return !isServiceProduct(p);
}

export async function fetchWarehouseProducts(ctx?: { signal?: AbortSignal }) {
  // Accepts the React Query context shape so screens can keep passing
  // this function directly as queryFn — its `signal` is forwarded to the
  // request (hardening B18: unmount cancels the catalogue download).
  const { data } = await api.getInventoryProducts(ctx?.signal);
  const rawList: unknown = Array.isArray(data) ? data : data?.products;
  const list = Array.isArray(rawList) ? rawList : [];
  return list as Array<{
    id: string;
    name: string;
    sku?: string;
    stockQuantity?: number;
    unit?: string;
    unitPrice?: number;
    isService?: boolean;
  }>;
}

export async function fetchCatalogServices() {
  const products = await fetchWarehouseProducts();
  return products.filter(isServiceProduct);
}

export async function fetchPhysicalInventoryProducts() {
  const products = await fetchWarehouseProducts();
  return products.filter(isPhysicalInventoryProduct);
}

/** ERP PATCH action: add_service — syncs line items to job in ERP. */
export async function addJobServices(
  jobId: string,
  services: Array<{ description: string; quantity: number; unitRate: number }>,
  actor: string,
  idempotencyKey?: string
) {
  return transitionJob(jobId, {
    action: "add_service",
    services,
    actor,
  }, idempotencyKey);
}

/** ERP PATCH action: save_inventory_usage — persists used stock quantities directly from technician screen. */
export async function saveJobInventoryUsage(
  jobId: string,
  items: Array<{ id: string; quantityActual: number }>,
  actor: string,
  idempotencyKey?: string
) {
  return transitionJob(jobId, {
    action: "save_inventory_usage",
    // ERP JobsService.saveInventoryUsage reads `quantityActual` (it also
    // accepts `itemId` for the id). It used to be sent as `actualQty`, which
    // the ERP ignores — every save silently wrote quantityActual = 0 and
    // wiped the technician's recorded usage. `actualQty` is kept only as a
    // legacy alias; `quantityActual` is the field the ERP persists.
    items: items.map((it) => ({
      id: it.id,
      quantityActual: it.quantityActual,
      actualQty: it.quantityActual,
    })),
    actor,
  }, idempotencyKey);
}

/**
 * apiRequest() resolves with `{ queued: true }` when a write was stored in
 * the offline queue instead of reaching the ERP. Callers must not report
 * such results as "saved/sent" — the ERP has not seen them yet, and a
 * queued write the server later rejects (4xx) is dropped by the sync drain.
 */
export function isQueuedOfflineResult(result: unknown): boolean {
  return (
    !!result &&
    typeof result === "object" &&
    (result as { queued?: unknown }).queued === true
  );
}

export async function batchAcceptJobs(jobIds: string[], technicianId: string, idempotencyKey?: string) {
  try {
    return await api.batchAcceptJobs({ jobIds, technicianId }, idempotencyKey);
  } finally {
    invalidateFunnel("jobs:");
    invalidateFunnel("requests:");
  }
}

export function isJobVisibleToTechnician(job: Job, technicianId: string) {
  if (job.status === "TechnicianReassigned") return false;
  if (job.assignedTechnicianId === technicianId) return true;
  return (job.assignments || []).some(
    (a: { technicianId: string; status?: string }) => a.technicianId === technicianId && a.status !== "Removed"
  );
}
