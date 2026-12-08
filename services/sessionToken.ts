import * as SecureStore from "expo-secure-store";

/**
 * In-memory session cache for the API interceptor (audit P3).
 *
 * The interceptor used to await TWO SecureStore reads (API URL override +
 * auth token) plus a dynamic import on EVERY request. On low-end Android
 * the keystore is one of the slowest storage APIs in the app, and the
 * jobs/requests polling rate multiplied that cost across the whole shift.
 *
 * This module holds the token and the base-URL override in memory,
 * hydrated from SecureStore exactly once (first cold read), and updated
 * by every write path (login, silent refresh, tenant switch, logout) so
 * the cache can never serve a stale token. SecureStore remains the
 * durable store — this is only a read-through cache in front of it.
 */

const KEY_TOKEN = "wms_auth_token";
const KEY_API_URL = "wms_api_url";

let cachedToken: string | null = null;
let tokenHydrated = false;
let tokenInflight: Promise<string | null> | null = null;

let cachedApiUrl: string | null = null;
let apiUrlHydrated = false;
let apiUrlInflight: Promise<string | null> | null = null;

export async function getCachedAuthToken(): Promise<string | null> {
  if (tokenHydrated) return cachedToken;
  if (!tokenInflight) {
    tokenInflight = SecureStore.getItemAsync(KEY_TOKEN)
      .then((value) => {
        cachedToken = value;
        tokenHydrated = true;
        return value;
      })
      .catch(() => null)
      .finally(() => {
        tokenInflight = null;
      });
  }
  return tokenInflight;
}

export function setCachedAuthToken(token: string | null) {
  cachedToken = token;
  tokenHydrated = true;
}

export async function getCachedApiUrlOverride(): Promise<string | null> {
  if (apiUrlHydrated) return cachedApiUrl;
  if (!apiUrlInflight) {
    apiUrlInflight = SecureStore.getItemAsync(KEY_API_URL)
      .then((value) => {
        cachedApiUrl = value;
        apiUrlHydrated = true;
        return value;
      })
      .catch(() => null)
      .finally(() => {
        apiUrlInflight = null;
      });
  }
  return apiUrlInflight;
}

export function setCachedApiUrlOverride(url: string | null) {
  cachedApiUrl = url;
  apiUrlHydrated = true;
}

/** Drop the token from memory (logout / invalid token). The tenant URL
 * override deliberately survives — it is a device setting, not a session. */
export function clearCachedAuthToken() {
  cachedToken = null;
  tokenHydrated = true;
}

/**
 * Employee-id read-through cache (hardening B15). The offline queue used
 * to read + JSON.parse SecureStore on EVERY enqueue and EVERY count —
 * keystore reads are among the slowest calls on low-end Android, and
 * telemetry pings made them constant. The auth store keeps this in step
 * (set on login/hydrate, cleared on logout); syncService falls back to a
 * SecureStore read only on a cold cache.
 */
let cachedEmployeeId: string | null = null;
let employeeIdHydrated = false;

export function getCachedEmployeeId(): string | null {
  return employeeIdHydrated ? cachedEmployeeId : null;
}

export function setCachedEmployeeId(id: string | null) {
  cachedEmployeeId = id;
  employeeIdHydrated = true;
}

export function clearCachedEmployeeId() {
  cachedEmployeeId = null;
  employeeIdHydrated = true;
}

/**
 * Server-time anchor (hardening C8). Every ERP response carries an HTTP
 * `Date` header; the api.ts interceptor feeds it to noteServerDateHeader,
 * which keeps `serverMs - deviceMs` here (and in SecureStore, so a cold
 * start has a last-known offset before the first response lands). Both
 * clocks tick at the same rate, so the offset stays valid until the
 * device clock is changed — at which point the next response re-anchors
 * it. pktTime.serverNow() consumes getServerTimeOffsetMs().
 */
const KEY_SERVER_TIME = "wms_server_time_offset";

let serverOffsetMs = 0;
let serverOffsetHydrated = false;
let serverOffsetInflight: Promise<void> | null = null;

export function noteServerDateHeader(dateHeader: string | null | undefined) {
  if (!dateHeader) return;
  const serverMs = Date.parse(dateHeader);
  if (Number.isNaN(serverMs)) return;
  serverOffsetMs = serverMs - Date.now();
  serverOffsetHydrated = true;
  SecureStore.setItemAsync(KEY_SERVER_TIME, String(serverOffsetMs)).catch(() => {});
}

export function getServerTimeOffsetMs(): number {
  if (!serverOffsetHydrated && !serverOffsetInflight) {
    serverOffsetInflight = SecureStore.getItemAsync(KEY_SERVER_TIME)
      .then((raw) => {
        const parsed = raw != null ? Number(raw) : NaN;
        if (!Number.isNaN(parsed)) serverOffsetMs = parsed;
        serverOffsetHydrated = true;
      })
      .catch(() => {
        serverOffsetHydrated = true;
      })
      .finally(() => {
        serverOffsetInflight = null;
      });
  }
  return serverOffsetMs;
}
