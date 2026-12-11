import { create } from "zustand";
import { Alert } from "react-native";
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
  /** Minimum native version floor (audit fix 1) — absent = no enforcement. */
  minAppVersion?: string | number | null;
  /** Minimum native build floor — absent = no enforcement. */
  minBuildNumber?: string | number | null;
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
  /**
   * Sign out. Audit fix 5(a): the offline queue is never destroyed
   * silently. Unsent WORK actions (expenses, completions, accepts —
   * telemetry pings are disposable and always dropped) are either kept
   * on the phone for the same employee's next sign-in or discarded only
   * after an explicit choice:
   *  - default (voluntary sign-out): if unsent work exists, a dialog
   *    states the count and offers "Keep on this phone" vs "Discard
   *    them". Sign-out completes either way.
   *  - `preserveQueue` (server-forced revocation — the user cannot
   *    consent): work rows are kept, no dialog; the caller warns with
   *    the returned count.
   *  - `queueDiscardConfirmed`: caller already showed the discard
   *    dialog (e.g. switch-tenant) — discard without asking again.
   * Kept rows are owner-scoped: syncService only ever drains/counts the
   * signed-in employee's rows, so another person signing in on this
   * phone can neither send nor see them; they send when the same
   * employee signs in again. The jobs cache (customer/job data) is
   * always wiped.
   */
  logout: (opts?: {
    preserveQueue?: boolean;
    queueDiscardConfirmed?: boolean;
  }) => Promise<{ preservedWorkCount: number; discardedWorkCount: number }>;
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

  logout: async (opts) => {
    // Ordinary logout deliberately keeps the cached face embedding (keyed by
    // employee id): face setup is a one-time enrolment and must not re-ask
    // after every logout/login. The cache is cleared on account switch
    // (setSession) and on a forced session reset (hydrate with a bad token).
    // Tracking is on-shift only and tied to this session: clear the
    // on-shift flag and stop location updates on logout.
    const ownerId = get().employee?.id ?? null;

    // Audit fix 5(a): count this employee's unsent WORK actions before
    // touching anything. Telemetry pings are excluded — they are
    // disposable, always dropped, and must not inflate the warning
    // ("37 actions lost" when 36 are GPS pings would train technicians
    // to ignore the dialog). Dead-lettered rows count too: they are
    // work the office still needs to hear about.
    let workCount = 0;
    if (ownerId) {
      try {
        const db = await getDatabase();
        const row = await db.getFirstAsync<{ c: number }>(
          `SELECT COUNT(*) as c FROM pending_mutations
           WHERE ownerId = ? AND endpoint NOT LIKE '%/api/mobile/telemetry%'`,
          [ownerId]
        );
        workCount = row?.c ?? 0;
      } catch {
        /* count unavailable — treat as none rather than block sign-out */
      }
    }

    let preserve = opts?.preserveQueue === true;
    if (workCount > 0 && !preserve && !opts?.queueDiscardConfirmed) {
      // Voluntary sign-out with unsent work: explicit choice, mirroring
      // the switch-tenant discard dialog. Sign-out proceeds either way —
      // the choice is only about the queued work.
      preserve = await new Promise<boolean>((resolve) => {
        Alert.alert(
          "Unsynced work on this phone",
          `You have ${workCount} offline action${workCount === 1 ? "" : "s"} (expenses, job updates) that haven't reached the office yet. Keep them on this phone and they'll send when you sign in again — or discard them permanently.`,
          [
            {
              text: "Discard them",
              style: "destructive",
              onPress: () => resolve(false),
            },
            { text: "Keep on this phone", onPress: () => resolve(true) },
          ],
          // Dismissing the dialog must never destroy work: default keep.
          { cancelable: true, onDismiss: () => resolve(true) }
        );
      });
    }

    try {
      const { setOnShiftFlag, stopTelemetry } = await import("@/services/telemetryService");
      await setOnShiftFlag(false);
      await stopTelemetry();
    } catch {
      /* best-effort — stopTelemetry records unconfirmed stops itself */
    }
    await SecureStore.deleteItemAsync(KEY_TOKEN);
    clearCachedAuthToken();
    clearCachedEmployeeId();
    await SecureStore.deleteItemAsync(KEY_EMPLOYEE);
    await SecureStore.deleteItemAsync(KEY_APP_CONFIG).catch(() => {});
    await SecureStore.deleteItemAsync("wms_must_reset_pin").catch(() => {});
    await SecureStore.deleteItemAsync("wms_pending_current_pin").catch(() => {});
    try {
      const db = await getDatabase();
      // Jobs cache always goes (customer/job data must not outlive the
      // session on a shared phone). Queue rows are owner-scoped: only
      // THIS employee's rows are ever deleted here, so one person's
      // sign-out cannot destroy another's preserved queue.
      await db.execAsync("DELETE FROM local_jobs;");
      if (ownerId) {
        if (preserve) {
          // Keep work rows for the same employee's next sign-in; drop
          // only disposable telemetry pings.
          await db.runAsync(
            `DELETE FROM pending_mutations
             WHERE ownerId = ? AND endpoint LIKE '%/api/mobile/telemetry%'`,
            [ownerId]
          );
        } else {
          await db.runAsync(`DELETE FROM pending_mutations WHERE ownerId = ?`, [ownerId]);
        }
      }
    } catch {
      /* storage unavailable — session keys above are already cleared */
    }
    // Dashboard sync badges describe the signed-in employee; reset so a
    // preserved queue is not shown as the next person's pending work.
    // The drain recounts exactly on next sign-in.
    try {
      const { useSyncStore } = await import("@/store/syncStore");
      useSyncStore.getState().setPendingCount(0);
      useSyncStore.getState().setFailedCount(0);
      useSyncStore.getState().setJobsCacheServedAt(null);
    } catch {
      /* ignore */
    }
    void stopContinuousJobRing();
    set({ token: null, employee: null, appConfig: null, isAuthenticated: false });
    return {
      preservedWorkCount: preserve ? workCount : 0,
      discardedWorkCount: preserve ? 0 : workCount,
    };
  },

  isTechnician: () => get().employee?.role === "technician",
}));
