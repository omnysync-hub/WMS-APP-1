import { create } from "zustand";
import * as SecureStore from "expo-secure-store";
import type { Employee } from "@/types";
import { isSignedMobileToken } from "@/services/authToken";
import {
  clearCachedAuthToken,
  clearCachedEmployeeId,
  setCachedAuthToken,
  setCachedEmployeeId,
} from "@/services/sessionToken";
import { clearCachedEnrollmentEmbedding } from "@/services/face/embeddingCache";
import { stopContinuousJobRing } from "@/services/jobAssignmentAlert";
import { getDatabase } from "@/db/database";

const KEY_TOKEN = "wms_auth_token";
const KEY_EMPLOYEE = "wms_employee";
const KEY_APP_CONFIG = "wms_app_config";

/** Server-provided app configuration (GET/POST /api/mobile/auth `appConfig`). */
export type AppConfig = {
  storekeeperPhone: string | null;
};

type AuthState = {
  token: string | null;
  employee: Employee | null;
  appConfig: AppConfig | null;
  isAuthenticated: boolean;
  isHydrated: boolean;
  /** Hardening C11: the saved-session read timed out (hung keystore on a
   * cheap phone). Stored credentials are left untouched — the user lands
   * on the login screen with a notice instead of a permanent spinner. */
  sessionReadFailed: boolean;
  /** Last face-embedding hydration failure (login / attendance), if any. */
  faceHydrationError: string | null;
  setFaceHydrationError: (message: string | null) => void;
  setSession: (token: string, employee: Employee, appConfig?: AppConfig | null) => Promise<void>;
  setAppConfig: (appConfig: AppConfig | null) => void;
  /** SKIP_LOGIN only — no signed token required. */
  setDevSession: (employee: Employee) => Promise<void>;
  setEmployee: (employee: Employee) => void;
  hydrate: () => Promise<void>;
  logout: () => Promise<void>;
  isTechnician: () => boolean;
};

export const useAuthStore = create<AuthState>((set, get) => ({
  token: null,
  employee: null,
  appConfig: null,
  isAuthenticated: false,
  isHydrated: false,
  sessionReadFailed: false,
  faceHydrationError: null,

  setFaceHydrationError: (message) => set({ faceHydrationError: message }),

  setAppConfig: (appConfig) => {
    if (appConfig) {
      SecureStore.setItemAsync(KEY_APP_CONFIG, JSON.stringify(appConfig)).catch(() => {});
    } else {
      SecureStore.deleteItemAsync(KEY_APP_CONFIG).catch(() => {});
    }
    set({ appConfig });
  },

  setSession: async (token, employee, appConfig) => {
    if (!isSignedMobileToken(token)) {
      throw new Error(
        "Server returned an unsigned or malformed session token. Update the ERP mobile auth endpoint."
      );
    }
    // Account switch: drop the PREVIOUS employee's cached face embedding so a
    // different person signing in on this phone never reuses it. Same-employee
    // sign-ins keep the cache (face setup must survive logout/login).
    let previousId = get().employee?.id ?? null;
    if (!previousId) {
      try {
        const rawPrev = await SecureStore.getItemAsync(KEY_EMPLOYEE);
        if (rawPrev) previousId = (JSON.parse(rawPrev) as Employee)?.id ?? null;
      } catch {
        /* ignore */
      }
    }
    if (previousId && previousId !== employee.id) {
      await clearCachedEnrollmentEmbedding(previousId).catch(() => {});
    }
    await SecureStore.setItemAsync(KEY_TOKEN, token);
    setCachedAuthToken(token);
    await SecureStore.setItemAsync(KEY_EMPLOYEE, JSON.stringify(employee));
    setCachedEmployeeId(employee.id);
    // Server-provided app config rides along with the session when present;
    // when the caller doesn't pass one, any previously stored config is kept.
    if (appConfig !== undefined) {
      if (appConfig) {
        await SecureStore.setItemAsync(KEY_APP_CONFIG, JSON.stringify(appConfig)).catch(() => {});
      } else {
        await SecureStore.deleteItemAsync(KEY_APP_CONFIG).catch(() => {});
      }
    }
    // Clear leftover forced-PIN keys from older builds
    await SecureStore.deleteItemAsync("wms_must_reset_pin").catch(() => {});
    await SecureStore.deleteItemAsync("wms_pending_current_pin").catch(() => {});
    set({
      token,
      employee,
      isAuthenticated: true,
      ...(appConfig !== undefined ? { appConfig } : {}),
    });
  },

  setDevSession: async (employee) => {
    await SecureStore.deleteItemAsync(KEY_TOKEN).catch(() => {});
    clearCachedAuthToken();
    await SecureStore.setItemAsync(KEY_EMPLOYEE, JSON.stringify(employee));
    setCachedEmployeeId(employee.id);
    await SecureStore.deleteItemAsync("wms_must_reset_pin").catch(() => {});
    await SecureStore.deleteItemAsync("wms_pending_current_pin").catch(() => {});
    set({ token: null, employee, isAuthenticated: true });
  },

  setEmployee: (employee) => {
    SecureStore.setItemAsync(KEY_EMPLOYEE, JSON.stringify(employee)).catch(() => {});
    setCachedEmployeeId(employee.id);
    set({ employee });
  },

  hydrate: async () => {
    const READ_TIMEOUT = Symbol("hydrate-timeout");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Hardening C11: the three keystore reads used to be awaited with no
      // timeout — a hung SecureStore read on a cheap phone left the app on
      // the splash spinner forever. Race them against 5s; on timeout the
      // stored session is left UNTOUCHED (it may be perfectly valid) and
      // the user lands on login with a notice (sessionReadFailed).
      const reads = await Promise.race([
        Promise.all([
          SecureStore.getItemAsync(KEY_TOKEN),
          SecureStore.getItemAsync(KEY_EMPLOYEE),
          SecureStore.getItemAsync(KEY_APP_CONFIG),
        ]),
        new Promise<typeof READ_TIMEOUT>((resolve) => {
          timer = setTimeout(() => resolve(READ_TIMEOUT), 5000);
        }),
      ]);
      if (reads === READ_TIMEOUT) {
        set({ isHydrated: true, sessionReadFailed: true });
        return;
      }
      const [token, raw, rawConfig] = reads;

      let appConfig: AppConfig | null = null;
      if (rawConfig) {
        try {
          appConfig = JSON.parse(rawConfig) as AppConfig;
        } catch {
          appConfig = null;
        }
      }

      if (token && !isSignedMobileToken(token)) {
        await SecureStore.deleteItemAsync(KEY_TOKEN);
        clearCachedAuthToken();
        clearCachedEmployeeId();
        await SecureStore.deleteItemAsync(KEY_EMPLOYEE);
        await SecureStore.deleteItemAsync(KEY_APP_CONFIG).catch(() => {});
        if (raw) {
          try {
            const emp = JSON.parse(raw) as Employee;
            if (emp?.id) await clearCachedEnrollmentEmbedding(emp.id);
          } catch {
            /* ignore */
          }
        }
        set({ token: null, employee: null, appConfig: null, isAuthenticated: false, isHydrated: true, sessionReadFailed: false });
        return;
      }

      if (token && raw) {
        let employee: Employee;
        try {
          employee = JSON.parse(raw) as Employee;
        } catch {
          // Hardening A12: a corrupt stored employee record used to throw
          // into the outer catch, which only set isHydrated — the corrupt
          // bytes stayed in the keystore and re-threw on EVERY cold start
          // (a soft-brick until app data was cleared by hand). Treat it
          // like the bad-token path: clear the stored session so the next
          // launch is clean and the user can sign in again.
          await SecureStore.deleteItemAsync(KEY_TOKEN).catch(() => {});
          clearCachedAuthToken();
          clearCachedEmployeeId();
          await SecureStore.deleteItemAsync(KEY_EMPLOYEE).catch(() => {});
          await SecureStore.deleteItemAsync(KEY_APP_CONFIG).catch(() => {});
          set({ token: null, employee: null, appConfig: null, isAuthenticated: false, isHydrated: true, sessionReadFailed: false });
          return;
        }
        setCachedAuthToken(token);
        setCachedEmployeeId(employee.id);
        set({ token, employee, appConfig, isAuthenticated: true, isHydrated: true, sessionReadFailed: false });
      } else {
        set({ isHydrated: true, sessionReadFailed: false });
      }
    } catch {
      set({ isHydrated: true });
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  logout: async () => {
    // Ordinary logout deliberately keeps the cached face embedding (keyed by
    // employee id): face setup is a one-time enrolment and must not re-ask
    // after every logout/login. The cache is cleared on account switch
    // (setSession) and on a forced session reset (hydrate with a bad token).
    // Tracking is on-shift only and tied to this session: clear the
    // on-shift flag and stop location updates on logout.
    try {
      const { setOnShiftFlag, stopTelemetry } = await import("@/services/telemetryService");
      await setOnShiftFlag(false);
      await stopTelemetry();
    } catch {
      /* best-effort */
    }
    await SecureStore.deleteItemAsync(KEY_TOKEN);
    clearCachedAuthToken();
    clearCachedEmployeeId();
    await SecureStore.deleteItemAsync(KEY_EMPLOYEE);
    await SecureStore.deleteItemAsync(KEY_APP_CONFIG).catch(() => {});
    await SecureStore.deleteItemAsync("wms_must_reset_pin").catch(() => {});
    await SecureStore.deleteItemAsync("wms_pending_current_pin").catch(() => {});
    await getDatabase()
      .then((db) => db.execAsync("DELETE FROM pending_mutations; DELETE FROM local_jobs;"))
      .catch(() => {});
    void stopContinuousJobRing();
    set({ token: null, employee: null, appConfig: null, isAuthenticated: false });
  },

  isTechnician: () => get().employee?.role === "technician",
}));
