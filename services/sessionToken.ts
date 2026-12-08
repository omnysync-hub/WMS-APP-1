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
