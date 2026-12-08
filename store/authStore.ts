import { create } from "zustand";
import * as SecureStore from "expo-secure-store";
import type { Employee } from "@/types";
import { isSignedMobileToken } from "@/services/authToken";
import { clearCachedAuthToken, setCachedAuthToken } from "@/services/sessionToken";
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
    await SecureStore.deleteItemAsync("wms_must_reset_pin").catch(() => {});
    await SecureStore.deleteItemAsync("wms_pending_current_pin").catch(() => {});
    set({ token: null, employee, isAuthenticated: true });
  },

  setEmployee: (employee) => {
    SecureStore.setItemAsync(KEY_EMPLOYEE, JSON.stringify(employee)).catch(() => {});
    set({ employee });
  },

  hydrate: async () => {
    try {
      const [token, raw, rawConfig] = await Promise.all([
        SecureStore.getItemAsync(KEY_TOKEN),
        SecureStore.getItemAsync(KEY_EMPLOYEE),
        SecureStore.getItemAsync(KEY_APP_CONFIG),
      ]);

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
        set({ token: null, employee: null, appConfig: null, isAuthenticated: false, isHydrated: true });
        return;
      }

      if (token && raw) {
        const employee = JSON.parse(raw) as Employee;
        setCachedAuthToken(token);
        set({ token, employee, appConfig, isAuthenticated: true, isHydrated: true });
      } else {
        set({ isHydrated: true });
      }
    } catch {
      set({ isHydrated: true });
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
