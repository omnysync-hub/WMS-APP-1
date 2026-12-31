import axios, { AxiosRequestConfig } from "axios";
import { Alert, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { enqueueMutation, processSyncQueue } from "@/services/syncService";
import { isMobileAccessDisabledResponse } from "@/services/loginErrors";
import { describeApiError } from "@/services/apiErrors";
import { isSignedMobileToken } from "@/services/authToken";
import {
  clearCachedAuthToken,
  getCachedApiUrlOverride,
  getCachedAuthToken,
  noteServerDateHeader,
  setCachedApiUrlOverride,
  setCachedAuthToken,
} from "@/services/sessionToken";

/** Android emulator → host machine. Physical device: set EXPO_PUBLIC_API_URL to LAN IP. */
export const DEFAULT_ERP_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  (__DEV__
    ? Platform.OS === "android"
      ? "http://10.0.2.2:3001"
      : "http://localhost:3001"
    : "https://softwareworkmanservices.com.pk");

/** Mutable for Switch Tenant — also mirrored into SecureStore key `wms_api_url`. */
export let ERP_BASE_URL = DEFAULT_ERP_BASE_URL;

/**
 * Switch Tenant is pinned to KNOWN ERP servers only, so a tampered setting can never send the
 * technician's Bearer token to an arbitrary host. Add new tenants here (requires an app build).
 */
const KNOWN_ERP_ORIGINS = new Set<string>([
  "https://softwareworkmanservices.com.pk",
  "http://169.58.158.49",
  "https://hvac-erp-bay.vercel.app",
  "https://erp.workmanservices.pk",
]);
try {
  const configured = new URL(DEFAULT_ERP_BASE_URL).origin;
  if (configured.startsWith("https://")) KNOWN_ERP_ORIGINS.add(configured);
} catch {
  /* ignore malformed env */
}

export function isKnownErpOrigin(origin: string) {
  return KNOWN_ERP_ORIGINS.has(origin);
}

export function normalizeSafeApiBaseUrl(value: string): string | null {
  try {
    const parsed = new URL(value.trim());
    if (parsed.username || parsed.password || (parsed.pathname !== "/" && parsed.pathname !== "") || parsed.search || parsed.hash) return null;
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === "https:" && KNOWN_ERP_ORIGINS.has(parsed.origin)) return parsed.origin;
    // Dev builds only: local ERP over http on a private/LAN address.
    const privateHost =
      host === "localhost" || host === "127.0.0.1" || host === "10.0.2.2" ||
      /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    if (__DEV__ && parsed.protocol === "http:" && privateHost) return parsed.origin;
    return null;
  } catch {
    return null;
  }
}

export function setErpBaseUrl(url: string) {
  const safeUrl = normalizeSafeApiBaseUrl(url);
  if (!safeUrl) throw new Error("Unsafe API server address.");
  ERP_BASE_URL = safeUrl;
  apiClient.defaults.baseURL = ERP_BASE_URL;
  // Keep the interceptor's in-memory override cache in step (P3) — the
  // Switch Tenant screen writes SecureStore then calls this.
  setCachedApiUrlOverride(safeUrl);
}

export const apiClient = axios.create({
  baseURL: ERP_BASE_URL,
  timeout: 15000,
  headers: { "Content-Type": "application/json" },
});

apiClient.interceptors.request.use(async (config) => {
  // P3: token + base-URL override come from the in-memory session cache
  // (hydrated from SecureStore once at startup) — the old interceptor paid
  // two keystore round-trips and a dynamic import on EVERY request.
  const [override, token] = await Promise.all([
    getCachedApiUrlOverride(),
    getCachedAuthToken(),
  ]);
  if (override && override !== apiClient.defaults.baseURL) {
    const safeOverride = normalizeSafeApiBaseUrl(override);
    if (!safeOverride) {
      setCachedApiUrlOverride(null);
      await SecureStore.deleteItemAsync("wms_api_url");
    } else {
      setErpBaseUrl(safeOverride);
      config.baseURL = ERP_BASE_URL;
    }
  }
  // Identity/role come ONLY from the signed Bearer token; the server strips any x-actor-* headers.
  if (token) {
    if (!isSignedMobileToken(token)) {
      clearCachedAuthToken();
      await SecureStore.deleteItemAsync("wms_auth_token");
    } else {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

let handlingAccessDisabled = false;

/**
 * Silent session refresh: mobile tokens age out after 30 days, but the
 * server-side session lives until genuinely revoked (admin reset, mobile
 * access off, sign-out). On a 401 we exchange the current token for a fresh
 * one via POST /api/mobile/auth/refresh (same session) and retry once —
 * token age alone must never bounce a technician to the login screen.
 * Only an explicit SESSION_REVOKED answer from the refresh endpoint counts
 * as revocation; a transient refresh failure (5xx/503/network) leaves the
 * session untouched. Raw axios is used so the refresh call itself never
 * re-enters this interceptor.
 */
/**
 * Refresh outcome. The distinction matters: only an explicit 401
 * SESSION_REVOKED from the refresh endpoint proves the session is dead.
 * A 5xx/503 (SESSION_CHECK_UNAVAILABLE — e.g. the ERP database blinking),
 * a timeout or a network failure is TRANSIENT: the session may be
 * perfectly alive, and treating it as revocation logged technicians out
 * mid-shift. The old implementation collapsed every failure to `null`,
 * and the caller then fed the ORIGINAL request's generic 401 body
 * ("Invalid or expired mobile session.") to the access-disabled matcher,
 * whose broad session regexes turned the blip into a full logout.
 */
type RefreshOutcome =
  | { kind: "ok"; token: string }
  | { kind: "revoked" }
  | { kind: "transient" };

let refreshInFlight: Promise<RefreshOutcome> | null = null;

async function refreshMobileToken(): Promise<RefreshOutcome> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const current = await getCachedAuthToken();
        if (!current) return { kind: "transient" };
        const res = await axios.post(
          `${ERP_BASE_URL}/api/mobile/auth/refresh`,
          null,
          // Hardening B17: the refresh is a tiny call — a 10s ceiling keeps
          // a hanging refresh from stalling the 401-retry path on 2G.
          { headers: { Authorization: `Bearer ${current}` }, timeout: 10000 }
        );
        const next = (res.data as { token?: unknown })?.token;
        if (typeof next !== "string" || !next) return { kind: "transient" };
        await SecureStore.setItemAsync("wms_auth_token", next);
        setCachedAuthToken(next);
        const { useAuthStore } = await import("@/store/authStore");
        if (useAuthStore.getState().isAuthenticated) {
          useAuthStore.setState({ token: next });
        }
        return { kind: "ok", token: next };
      } catch (err) {
        if (axios.isAxiosError(err) && err.response?.status === 401) {
          const code = (err.response.data as { code?: unknown })?.code;
          if (code === "SESSION_REVOKED") return { kind: "revoked" };
        }
        return { kind: "transient" };
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

apiClient.interceptors.response.use(
  (res) => {
    // Hardening C8: anchor the server clock from the HTTP Date header on
    // every successful response — business timestamps are filed against
    // serverNow() (lib/pktTime) so a wrong device clock can't mis-file
    // punches, expenses or meter readings.
    noteServerDateHeader(res.headers?.date as string | undefined);
    return res;
  },
  async (error) => {
    if (axios.isAxiosError(error) && error.response) {
      noteServerDateHeader(error.response.headers?.date as string | undefined);
    }
    if (!axios.isAxiosError(error) || !error.response) {
      if (axios.isAxiosError(error)) error.message = describeApiError(error);
      return Promise.reject(error);
    }

    const status = error.response.status;
    const url = String(error.config?.url ?? "");
    const method = String(error.config?.method ?? "").toLowerCase();
    const isLoginPost =
      method === "post" &&
      (url.endsWith("/api/mobile/auth") || /\/api\/mobile\/auth(\?|$)/.test(url));

    if (isLoginPost) {
      return Promise.reject(error);
    }

    // One silent refresh + retry on 401 before any session-ending handling.
    const config = error.config as (typeof error.config & { __wmsRetried?: boolean }) | undefined;
    let sessionRevokedConfirmed = false;
    if (
      status === 401 &&
      config &&
      !config.__wmsRetried &&
      !url.includes("/api/mobile/auth/refresh")
    ) {
      const outcome = await refreshMobileToken();
      if (outcome.kind === "ok") {
        config.__wmsRetried = true;
        config.headers = config.headers ?? {};
        (config.headers as Record<string, string>).Authorization = `Bearer ${outcome.token}`;
        return apiClient.request(config);
      }
      if (outcome.kind === "transient") {
        // Server busy / unreachable during refresh: surface the original
        // error as a retryable failure and DO NOT fall through to the
        // access-disabled handling — the session was never proven dead.
        error.message = describeApiError(error);
        return Promise.reject(error);
      }
      // outcome.kind === "revoked": the refresh endpoint confirmed the
      // server-side session is gone — the logout handling below applies.
      sessionRevokedConfirmed = true;
    }

    if (
      !handlingAccessDisabled &&
      (sessionRevokedConfirmed || isMobileAccessDisabledResponse(status, error.response.data))
    ) {
      const { useAuthStore } = await import("@/store/authStore");
      if (useAuthStore.getState().isAuthenticated) {
        handlingAccessDisabled = true;
        try {
          const { stopTelemetry } = await import("@/services/telemetryService");
          stopTelemetry();
          // Audit fix 5(a): revocation is server-forced — the technician
          // cannot consent to losing a day of queued expenses/completions,
          // and access is often restored after an admin mistake. Preserve
          // the owner-scoped work queue (it can only ever send under this
          // same employee's next sign-in) and SAY SO with the count,
          // instead of the old silent wipe behind a bare "Access
          // disabled" alert.
          const { preservedWorkCount } = await useAuthStore
            .getState()
            .logout({ preserveQueue: true });
          Alert.alert(
            "Access disabled",
            preservedWorkCount > 0
              ? `Your mobile access has been disabled — contact your admin/HR. ${preservedWorkCount} offline action${preservedWorkCount === 1 ? "" : "s"} on this phone couldn't be sent; ${preservedWorkCount === 1 ? "it is" : "they are"} kept on this phone and will send if your access is turned back on. Please tell the office.`
              : "Your mobile access has been disabled — contact your admin/HR"
          );
        } finally {
          handlingAccessDisabled = false;
        }
      }
    }

    // Screens show `e.message`; make it the server's real reason, not "status code 400".
    error.message = describeApiError(error);
    return Promise.reject(error);
  }
);

/**
 * Queue write mutations when offline; callers pass `offlineQueue: true`.
 *
 * `idempotencyKey` (audit C1): sent as the `Idempotency-Key` header so the
 * ERP can dedupe a retried submit (F1) — and, just as importantly, stored
 * on the offline-queue row so a drain replay reuses the SAME key instead
 * of minting a new one. Keys are per logical action and stable across
 * retries of that action; see the call sites in jobsService.
 */
/**
 * True when a request never reached the server (offline / DNS / timeout) —
 * the same test apiRequest uses to decide a mutation may queue offline.
 * Callers that must distinguish "queue it" from "the server said no"
 * (audit P8 photo uploads) use this instead of re-deriving it.
 */
export function isNetworkFailure(err: unknown): boolean {
  return axios.isAxiosError(err) && (!err.response || err.code === "ERR_NETWORK");
}

export async function apiRequest<T = unknown>(
  config: AxiosRequestConfig & { offlineQueue?: boolean; idempotencyKey?: string }
): Promise<T> {
  const { idempotencyKey, ...requestConfig } = config;
  if (idempotencyKey) {
    requestConfig.headers = {
      ...(requestConfig.headers as Record<string, string> | undefined),
      "Idempotency-Key": idempotencyKey,
    };
  }
  try {
    const res = await apiClient.request<T>(requestConfig);
    return res.data;
  } catch (err: unknown) {
    const isNetwork =
      axios.isAxiosError(err) && (!err.response || err.code === "ERR_NETWORK");
    if (config.offlineQueue && isNetwork && config.method && config.url) {
      await enqueueMutation({
        endpoint: config.url,
        method: config.method.toUpperCase(),
        payload: config.data ?? {},
        idempotencyKey,
      });
      // Kick a drain immediately — connectivity may already be back, and the
      // queue previously only drained on a NetInfo transition.
      void processSyncQueue();
      return { queued: true } as T;
    }
    // Surface the ERP's `{ error }` message (e.g. "at least one proof-of-work photo is required",
    // "Forbidden: role 'x' lacks permission 'jobs.complete'") instead of axios' generic text.
    if (axios.isAxiosError(err) && err.response?.data) {
      const data = err.response.data as { error?: unknown };
      if (typeof data.error === "string" && data.error.trim()) {
        const wrapped = new Error(data.error) as Error & { status?: number; cause?: unknown };
        wrapped.status = err.response.status;
        wrapped.cause = err;
        throw wrapped;
      }
    }
    throw err;
  }
}

export const api = {
  login: (credentials: {
    username?: string;
    phone?: string;
    email?: string;
    employeeId?: string;
    password: string;
    deviceId: string;
    deviceName: string;
  }) => apiClient.post("/api/mobile/auth", { ...credentials, appId: "main" }),

  logoutMobileSession: () => apiClient.delete("/api/mobile/auth"),

  getProfile: (employeeId: string) =>
    apiClient.get(`/api/mobile/auth?employeeId=${employeeId}`),

  registerPushToken: (data: {
    employeeId: string;
    token: string;
    platform: string;
    deviceModel: string;
    osVersion: string;
    appVersion?: string;
  }) => apiClient.post("/api/mobile/push-token", data),

  getRequests: (technicianId: string, limit = 20) =>
    apiClient.get(`/api/mobile/requests`, { params: { technicianId, limit } }),

  respondRequest: (
    requestId: string,
    data: {
      employeeId: string;
      actionStatus: "accepted" | "rejected" | "acknowledged";
      notes?: string;
      etaMinutes?: number;
    }
  ) => apiClient.post(`/api/mobile/requests/${requestId}/respond`, data),

  sendTelemetry: (data: {
    employeeId: string;
    lat: number;
    lng: number;
    /** True accuracy radius in metres; null when the OS reported none. */
    accuracy: number | null;
    /** OS-reported mock-location flag (Android). The ERP rejects mocked fixes as position. */
    mocked?: boolean;
    /** 0..1 fraction (the ERP stores the fraction; its UI converts to %). Omit when unknown — never fabricate a level. */
    batteryLevel?: number;
    isMoving: boolean;
    speed: number;
    source?: string;
    timestamp?: string;
  }) =>
    apiRequest({
      method: "POST",
      url: "/api/mobile/telemetry",
      data,
      offlineQueue: true,
    }),

  /**
   * Batch telemetry: a deferred background-location batch or an offline
   * backlog chunk in ONE request/queue row. The ERP stores each point
   * at its capture timestamp (offline-mapping fix 2026-12-11), so the
   * whole offline route survives reconnect instead of only the newest
   * point. Queued offline exactly like single pings.
   */
  sendTelemetryBatch: (data: {
    employeeId: string;
    pings: Array<{
      lat: number;
      lng: number;
      accuracy: number | null;
      mocked?: boolean;
      batteryLevel?: number;
      isMoving: boolean;
      speed: number;
      source?: string;
      timestamp?: string;
    }>;
  }) =>
    apiRequest({
      method: "POST",
      url: "/api/mobile/telemetry",
      data,
      offlineQueue: true,
    }),

  getLocationConsent: (employeeId?: string) =>
    apiClient.get("/api/mobile/consent", {
      params: employeeId ? { employeeId } : undefined,
    }),

  acknowledgeLocationConsent: (data: {
    employeeId?: string;
    deviceModel?: string;
    policyVersion?: string;
  }) => apiClient.post("/api/mobile/consent", data),

  // Lite list mode (?view=mobile): the ERP returns an explicit select
  // whitelist — no completionPhotos base64, no full Employee record, no
  // unbounded hisaab/inventory/stock-return/history collections — as a
  // { jobs, nextCursor } envelope. Limit 200 covers a technician's active
  // + recent jobs in one page; the full payload for one job still comes
  // from getJob (GET /api/jobs/[id]) on the detail screen.
  // Hardening B17/B18: read helpers take an explicit 25s ceiling (the old
  // single 15s global timeout killed the 200-row jobs list mid-download
  // on 3G and made the retry policy meaningless) and an optional
  // AbortSignal so React Query can cancel a fetch whose screen unmounted.
  getJobs: (technicianId: string, status?: string, signal?: AbortSignal) =>
    apiClient.get(`/api/jobs`, {
      params: { technicianId, status, view: "mobile", limit: 200 },
      timeout: 25000,
      signal,
    }),

  getJob: (jobId: string, signal?: AbortSignal) =>
    apiClient.get(`/api/jobs/${jobId}`, { timeout: 25000, signal }),

  // Hardening B17: job mutations can carry multi-MB photo payloads
  // (Finish photos, stock returns) — on 2G the old 15s global timeout
  // aborted them mid-upload and the user re-submitted (the exact F1
  // double-submit class). 120s ceiling for mutation helpers; the
  // idempotency keys make an eventual retry safe.
  updateJobStatus: (jobId: string, payload: Record<string, unknown>, idempotencyKey?: string) =>
    apiRequest({
      method: "PATCH",
      url: `/api/jobs/${jobId}`,
      data: payload,
      offlineQueue: true,
      idempotencyKey,
      timeout: 120000,
    }),

  batchAcceptJobs: (data: { jobIds: string[]; technicianId: string }, idempotencyKey?: string) =>
    apiRequest({
      method: "POST",
      url: "/api/jobs",
      data: { action: "batch_accept", ...data },
      offlineQueue: true,
      idempotencyKey,
      timeout: 120000,
    }),

  submitTechnicianExpense: (data: {
    technicianId: string;
    amount: number;
    category: string;
    note?: string;
    expenseDate?: string;
    receiptUrl?: string;
    receiptUrls?: string[];
    photos?: string[];
  }, idempotencyKey?: string) =>
    apiRequest<{
      id: string;
      amount: number;
      category: string;
      note: string;
      allocationCount: number;
      queued?: boolean;
    }>({
      method: "POST",
      url: "/api/mobile/expenses",
      data,
      offlineQueue: true,
      idempotencyKey,
      // Receipt photos ride along as data URLs — same 2G reasoning as
      // updateJobStatus (hardening B17).
      timeout: 120000,
    }),

  requestJobInventory: (
    jobId: string,
    data: { technicianId: string; item: string; qtyRequested: number; productId?: string },
    idempotencyKey?: string
  ) =>
    apiRequest({
      method: "POST",
      url: `/api/jobs/${jobId}/inventory-request`,
      data,
      offlineQueue: true,
      idempotencyKey,
      timeout: 120000,
    }),

  returnJobStock: (
    jobId: string,
    data: {
      technicianId: string;
      item: string;
      qtyReturned: number;
      /** Job line the parts came from — ERP resolves the warehouse product via its "(SKU)". */
      jobItemId?: string;
      productId?: string;
    },
    idempotencyKey?: string
  ) =>
    apiRequest({
      method: "POST",
      url: `/api/jobs/${jobId}/stock-return`,
      data,
      offlineQueue: true,
      idempotencyKey,
      timeout: 120000,
    }),

  getInventoryProducts: (signal?: AbortSignal) =>
    apiClient.get("/api/inventory", { timeout: 25000, signal }),

  getTechnicianLedger: (technicianId: string, signal?: AbortSignal) =>
    apiClient.get("/api/accounts", {
      params: { view: "technicians", technicianId },
      timeout: 25000,
      signal,
    }),

  getEssEmployee: (employeeId: string, signal?: AbortSignal) =>
    apiClient.get(`/api/hrm/employees/${employeeId}`, { timeout: 25000, signal }),

  raiseGrievance: (data: {
    employeeId: string;
    category: string;
    description: string;
  }) =>
    apiClient.post("/api/hrm/grievances", {
      action: "raise",
      ...data,
    }),

  getLeaves: (employeeId: string, signal?: AbortSignal) =>
    apiClient.get(`/api/mobile/leaves?employeeId=${employeeId}`, {
      timeout: 25000,
      signal,
    }),

  submitLeave: (data: {
    employeeId: string;
    leaveTypeId?: string;
    leaveType?: string;
    startDate: string;
    endDate: string;
    reason: string;
  }) => apiClient.post("/api/mobile/leaves", data),

  getGeofenceZones: (activeOnly = true, employeeId?: string) =>
    apiClient.get(`/api/geofence-zones`, {
      params: {
        activeOnly: activeOnly ? "true" : "false",
        ...(employeeId ? { employeeId } : {}),
      },
    }),

  punchAttendance: (data: {
    employeeId: string;
    projectId?: string;
    geofenceZoneId?: string;
    lat: number;
    lng: number;
    /** True accuracy radius (m) of the punch fix; null when unreported. */
    accuracy?: number | null;
    /** OS mock-location flag for the punch fix; the ERP flags such punches for review. */
    mocked?: boolean;
    timestamp: string;
    faceMatchScore: number;
    livenessScore?: number;
    deviceId: string;
    notes?: string;
    backupPassword?: string;
    punchType?: "CHECK_IN" | "CHECK_OUT";
  }) =>
    apiRequest({
      method: "POST",
      url: "/api/attendance",
      data,
      // Attendance is proof-of-presence; a stale queued punch must not be
      // replayed later as a new check-in/out.
      offlineQueue: false,
      // Hardening B17: a punch is a small payload but it is filed at
      // shift start, often on the worst link of the day — 20s, not 15s.
      timeout: 20000,
    }),

  getAttendanceHistory: (employeeId: string, limit = 50, signal?: AbortSignal) =>
    apiClient.get(`/api/attendance`, {
      params: { employeeId, limit },
      timeout: 25000,
      signal,
    }),

  enrollFace: (
    employeeId: string,
    data: {
      embedding: number[];
      enrolledAt?: string;
      actorName?: string;
      actorRole?: string;
      actorId?: string;
    }
  ) => apiClient.post(`/api/employees/${employeeId}/enrollment`, data),

  getEnrollmentStatus: (employeeId: string, includeEmbedding = false) =>
    apiClient.get(`/api/employees/${employeeId}/enrollment`, {
      params: includeEmbedding ? { includeEmbedding: "true" } : undefined,
    }),
};
