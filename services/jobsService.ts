import { api } from "@/services/api";
import { cacheJobs } from "@/services/syncService";
import type { Job } from "@/types";

export async function fetchJobs(technicianId: string, status?: string) {
  try {
    // api.getJobs requests the ERP's lite list mode (?view=mobile), which
    // answers with a { jobs, nextCursor } envelope — the data?.jobs branch
    // below unwraps it (the array branch stays for older cached responses).
    const { data } = await api.getJobs(technicianId, status);
    const jobs: Job[] = Array.isArray(data) ? data : data?.jobs ?? data?.data ?? [];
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
    return jobs;
  } catch (err) {
    try {
      const { getDatabase } = await import("@/db/database");
      const db = await getDatabase();
      const rows = await db.getAllAsync<{
        id: string;
        jobNumber: string;
        status: string;
        customerJson: string;
        itemsJson: string;
      }>("SELECT * FROM local_jobs ORDER BY updatedAt DESC");
      if (rows && rows.length > 0) {
        return rows.map((r) => ({
          id: r.id,
          jobNumber: r.jobNumber,
          status: r.status as any,
          customer: JSON.parse(r.customerJson),
          items: JSON.parse(r.itemsJson),
        })) as Job[];
      }
    } catch {
      /* ignore offline fallback errors */
    }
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
    const { data } = await api.getJobs(technicianId);
    const jobs: Job[] = Array.isArray(data) ? data : data?.jobs ?? data?.data ?? [];
    void cacheJobs(
      jobs.map((job) => ({
        id: job.id,
        jobNumber: job.jobNumber,
        status: job.status,
        customerJson: JSON.stringify(job.customer ?? { name: job.customerName }),
        itemsJson: JSON.stringify(job.items ?? []),
      }))
    ).catch(() => {
      /* SQLite cache failure must never prevent expenses from loading */
    });
    const unallocatedClaims: ExpenseClaimRow[] =
      !Array.isArray(data) && Array.isArray(data?.unallocatedExpenseClaims)
        ? data.unallocatedExpenseClaims
        : [];
    return { jobs, unallocatedClaims };
  } catch (err) {
    // Offline: fall back to the cached jobs exactly like fetchJobs —
    // unallocated claims need the server, so the list degrades to the
    // job-nested view the app has always had offline.
    const jobs = await fetchJobs(technicianId);
    return { jobs, unallocatedClaims: [] };
  }
}

export async function fetchJob(jobId: string) {
  const { data } = await api.getJob(jobId);
  return (data?.job ?? data) as Job;
}

export async function transitionJob(
  jobId: string,
  payload: Record<string, unknown>
) {
  return api.updateJobStatus(jobId, payload);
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
  input: { technicianId: string; item: string; qtyRequested: number; productId?: string }
) {
  return api.requestJobInventory(jobId, input);
}

export async function returnJobStock(
  jobId: string,
  input: {
    technicianId: string;
    item: string;
    qtyReturned: number;
    jobItemId?: string;
    productId?: string;
  }
) {
  return api.returnJobStock(jobId, input);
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

export async function fetchWarehouseProducts() {
  const { data } = await api.getInventoryProducts();
  const list = Array.isArray(data) ? data : data?.products ?? [];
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
  actor: string
) {
  return transitionJob(jobId, {
    action: "add_service",
    services,
    actor,
  });
}

/** ERP PATCH action: save_inventory_usage — persists used stock quantities directly from technician screen. */
export async function saveJobInventoryUsage(
  jobId: string,
  items: Array<{ id: string; quantityActual: number }>,
  actor: string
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
  });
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

export async function batchAcceptJobs(jobIds: string[], technicianId: string) {
  return api.batchAcceptJobs({ jobIds, technicianId });
}

export function isJobVisibleToTechnician(job: Job, technicianId: string) {
  if (job.status === "TechnicianReassigned") return false;
  if (job.assignedTechnicianId === technicianId) return true;
  return (job.assignments || []).some(
    (a: { technicianId: string; status?: string }) => a.technicianId === technicianId && a.status !== "Removed"
  );
}
