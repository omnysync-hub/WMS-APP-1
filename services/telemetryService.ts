import * as Location from "expo-location";
import { AppState } from "react-native";
import * as SecureStore from "expo-secure-store";
import {
  KEY_TELEMETRY_EMPLOYEE,
  TELEMETRY_DISTANCE_M,
  TELEMETRY_MOVING_INTERVAL_MS,
  TELEMETRY_STATIONARY_INTERVAL_MS,
  TELEMETRY_TASK_NAME,
} from "@/constants/location";
import {
  getOnShiftFlag,
  isTelemetryTaskRegistered,
  sendLocationPing,
  setCachedTelemetryEmployee,
  setOnShiftFlag,
} from "@/services/telemetryBackgroundTask";
import { getLocationPermState } from "@/services/locationPermissions";
import { fetchTodayOnShift } from "@/services/attendanceService";
import {
  clearTelemetryStopPending,
  isTelemetryStopPending,
  markTelemetryStopPending,
  setTelemetryStatus,
} from "@/services/telemetryStatus";

export { getOnShiftFlag, setOnShiftFlag };
export {
  useTelemetryStatusStore,
  getTelemetryStatus,
  hydrateTelemetryStatus,
} from "@/services/telemetryStatus";
export type { TelemetryState } from "@/services/telemetryStatus";

/**
 * Is the background location task running? `null` = the OS check itself
 * failed, so the true state is unknown — callers must not read that as
 * "stopped" (audit fix 5d: the old `.catch(() => false)` let a failed
 * check masquerade as a confirmed stop after clock-out).
 */
async function isTelemetryRunning(): Promise<boolean | null> {
  try {
    return await Location.hasStartedLocationUpdatesAsync(TELEMETRY_TASK_NAME);
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Start background location updates for a technician.
 * Requires foreground + background grants already obtained.
 * Must run while app is in foreground (Android FGS restriction).
 *
 * Audit fix 5(d): every outcome is recorded in the telemetry status store
 * (services/telemetryStatus) so a failed start surfaces as a dashboard
 * banner instead of silently leaving a shift untracked.
 */
export async function startTelemetry(employeeId: string): Promise<boolean> {
  const perms = await getLocationPermState();
  if (!perms.trackingReady) {
    setTelemetryStatus("start-failed", "location-permission-not-granted");
    return false;
  }

  setCachedTelemetryEmployee(employeeId);
  // A keystore write failure must not escape as an unhandled rejection
  // into fire-and-forget callers (gate heartbeat, launch resume) — the
  // in-memory cache above covers this session; the persisted id only
  // matters for background-task restarts.
  await SecureStore.setItemAsync(KEY_TELEMETRY_EMPLOYEE, employeeId).catch(() => {});

  const already = (await isTelemetryRunning()) === true;
  if (already) {
    try {
      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.BestForNavigation,
      });
      await sendLocationPing(employeeId, loc, "mobile_gps");
    } catch {
      /* ok */
    }
  }

  if (AppState.currentState !== "active" && !already) {
    // Android blocks starting FGS from background — retry when active.
    // Not a failure: leave the status untouched, the retry records the
    // real outcome. (Clock-in happens in the foreground, so this path is
    // a launch/resume race, not the normal start.)
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        sub.remove();
        void startTelemetry(employeeId).catch(() => {});
      }
    });
    return false;
  }

  try {
    await Location.startLocationUpdatesAsync(TELEMETRY_TASK_NAME, {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: TELEMETRY_MOVING_INTERVAL_MS,
      distanceInterval: TELEMETRY_DISTANCE_M,
      deferredUpdatesInterval: TELEMETRY_STATIONARY_INTERVAL_MS,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        // Android requires a persistent notification while background
        // location runs — this is that mandatory notice, worded as
        // location tracking (never as "syncing").
        notificationTitle: "Workman Services — On Shift",
        notificationBody: "Location tracking is active while you are on shift.",
        notificationColor: "#0D7A5F",
        killServiceOnDestroy: false,
      },
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.Other,
    });
  } catch (e) {
    // A restart attempt can throw while the previously-started task is
    // still alive — that is "running", not a failure.
    if ((await isTelemetryRunning()) === true) {
      setTelemetryStatus("running");
      void clearTelemetryStopPending();
      return true;
    }
    console.warn("[telemetry] startLocationUpdatesAsync failed:", e);
    setTelemetryStatus(
      "start-failed",
      e instanceof Error ? e.message : "startLocationUpdatesAsync failed"
    );
    return false;
  }

  setTelemetryStatus("running");
  void clearTelemetryStopPending();

  try {
    const loc = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.BestForNavigation,
    });
    await sendLocationPing(employeeId, loc, "mobile_gps");
  } catch {
    /* next background update */
  }

  return true;
}

/**
 * Stop background location updates and CONFIRM the stop.
 *
 * Audit fix 5(d): the old implementation swallowed every error, so GPS
 * could keep running after clock-out — a breach of the on-shift-only
 * rule — with no trace. Now: bounded retries with backoff, each verified
 * against hasStartedLocationUpdatesAsync. Returns true only when the task
 * is confirmed stopped. On failure the status store records "stop-failed"
 * (dashboard banner) and a persisted marker makes the next launch retry
 * the stop and re-raise the warning until a stop is confirmed.
 *
 * Note the on-shift flag is cleared by callers BEFORE this runs, and the
 * background task checks that flag before sending — so even while a stop
 * is unconfirmed, no pings leave the phone. This confirmation is about
 * the GPS hardware/task itself actually shutting down.
 */
export async function stopTelemetry(): Promise<boolean> {
  setCachedTelemetryEmployee(null);
  await SecureStore.deleteItemAsync(KEY_TELEMETRY_EMPLOYEE).catch(() => {});

  const MAX_ATTEMPTS = 3;
  let lastError: string | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const running = await isTelemetryRunning();
      if (running === false) {
        // Also clear legacy task registration edge cases: a registered
        // task that reports not-started can still be revived by the OS.
        if (await isTelemetryTaskRegistered().catch(() => false)) {
          await Location.stopLocationUpdatesAsync(TELEMETRY_TASK_NAME).catch(() => {});
          if ((await isTelemetryRunning()) === true) {
            lastError = "task-still-running-after-stop";
          } else {
            setTelemetryStatus("stopped");
            await clearTelemetryStopPending();
            return true;
          }
        } else {
          setTelemetryStatus("stopped");
          await clearTelemetryStopPending();
          return true;
        }
      } else {
        // running === true, or null (check failed — treat as running and
        // try to stop anyway; only a verified not-running confirms).
        await Location.stopLocationUpdatesAsync(TELEMETRY_TASK_NAME);
        const after = await isTelemetryRunning();
        if (after === false) {
          setTelemetryStatus("stopped");
          await clearTelemetryStopPending();
          return true;
        }
        lastError =
          after === true ? "task-still-running-after-stop" : "stop-could-not-be-verified";
      }
    } catch (e) {
      lastError = e instanceof Error ? e.message : "stopLocationUpdatesAsync failed";
    }
    if (attempt < MAX_ATTEMPTS) await sleep(attempt * 750);
  }

  console.warn(
    `[telemetry] stop NOT confirmed after ${MAX_ATTEMPTS} attempts (${lastError ?? "unknown"}) — ` +
      "GPS task may still be running off-shift; will retry on next launch."
  );
  setTelemetryStatus("stop-failed", lastError);
  await markTelemetryStopPending();
  return false;
}

/**
 * Launch/mount hook: if a previous session could not confirm the stop,
 * retry it now. Safe to call unconditionally — it no-ops when no stop is
 * pending, and stopping is always safe off-shift. (On-shift state is not
 * consulted: a pending stop means a clock-out/logout already decided
 * tracking must be off; a later clock-in starts it again explicitly.)
 */
export async function retryPendingTelemetryStop(): Promise<void> {
  if (await isTelemetryStopPending()) {
    await stopTelemetry();
  }
}

/**
 * Resume tracking after app hydrate if technician + permissions still
 * granted — and ONLY while on shift (persisted flag). A restart after
 * clock-out must not resume tracking; instead it re-attempts the stop so
 * a task that outlived its shift is shut down at the first opportunity.
 */
export async function resumeTelemetryIfPossible(employeeId: string): Promise<boolean> {
  if (!(await getOnShiftFlag())) {
    // Off shift: never start, and make sure a leftover task (missed stop,
    // OS restart race) is actually stopped rather than merely silent.
    if ((await isTelemetryRunning()) === true || (await isTelemetryStopPending())) {
      await stopTelemetry();
    }
    return false;
  }
  const perms = await getLocationPermState();
  if (!perms.trackingReady) {
    setTelemetryStatus("start-failed", "location-permission-not-granted");
    return false;
  }
  return startTelemetry(employeeId);
}

/**
 * Apply a known shift state to the tracking lifecycle: clock-in starts
 * tracking, clock-out stops it, and the persisted flag follows so restarts
 * and reboots land in the same state. Outcomes land in the telemetry
 * status store (startTelemetry/stopTelemetry record them) — a failed
 * start or unconfirmed stop is banner-visible, never discarded.
 */
export async function applyShiftState(employeeId: string, onShift: boolean): Promise<void> {
  if (onShift) {
    await setOnShiftFlag(true);
    const started = await startTelemetry(employeeId).catch((e: unknown) => {
      setTelemetryStatus(
        "start-failed",
        e instanceof Error ? e.message : "startTelemetry threw"
      );
      return false;
    });
    if (!started) {
      console.warn("[telemetry] clock-in tracking start failed — banner raised");
    }
  } else {
    await setOnShiftFlag(false);
    const stopped = await stopTelemetry().catch(() => false);
    if (!stopped) {
      console.warn("[telemetry] clock-out stop unconfirmed — banner + launch retry armed");
    }
  }
}

/**
 * Reconcile tracking with the server's attendance state (used on launch,
 * login, and after the permission flow). When the server state can't be
 * fetched (offline), fall back to the persisted flag: mid-shift restarts
 * resume, post-clock-out restarts stay stopped (and re-attempt the stop).
 */
export async function reconcileTelemetryWithServer(employeeId: string): Promise<void> {
  const onShift = await fetchTodayOnShift(employeeId);
  if (onShift === null) {
    await resumeTelemetryIfPossible(employeeId);
    return;
  }
  await applyShiftState(employeeId, onShift);
}
