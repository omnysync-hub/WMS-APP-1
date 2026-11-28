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

export { getOnShiftFlag, setOnShiftFlag };

/**
 * Start background location updates for a technician.
 * Requires foreground + background grants already obtained.
 * Must run while app is in foreground (Android FGS restriction).
 */
export async function startTelemetry(employeeId: string): Promise<boolean> {
  const perms = await getLocationPermState();
  if (!perms.trackingReady) return false;

  setCachedTelemetryEmployee(employeeId);
  await SecureStore.setItemAsync(KEY_TELEMETRY_EMPLOYEE, employeeId);

  const already = await Location.hasStartedLocationUpdatesAsync(TELEMETRY_TASK_NAME).catch(
    () => false
  );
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
    // Android blocks starting FGS from background — retry when active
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
    console.warn("[telemetry] startLocationUpdatesAsync deferred:", e);
    return false;
  }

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

export async function stopTelemetry() {
  setCachedTelemetryEmployee(null);
  await SecureStore.deleteItemAsync(KEY_TELEMETRY_EMPLOYEE).catch(() => {});
  const running = await Location.hasStartedLocationUpdatesAsync(TELEMETRY_TASK_NAME).catch(
    () => false
  );
  if (running) {
    await Location.stopLocationUpdatesAsync(TELEMETRY_TASK_NAME).catch(() => {});
  }
  // also clear legacy task registration edge cases
  if (await isTelemetryTaskRegistered()) {
    const still = await Location.hasStartedLocationUpdatesAsync(TELEMETRY_TASK_NAME).catch(
      () => false
    );
    if (still) {
      await Location.stopLocationUpdatesAsync(TELEMETRY_TASK_NAME).catch(() => {});
    }
  }
}

/**
 * Resume tracking after app hydrate if technician + permissions still
 * granted — and ONLY while on shift (persisted flag). A restart after
 * clock-out must not resume tracking.
 */
export async function resumeTelemetryIfPossible(employeeId: string): Promise<boolean> {
  const perms = await getLocationPermState();
  if (!perms.trackingReady) return false;
  if (!(await getOnShiftFlag())) return false;
  return startTelemetry(employeeId);
}

/**
 * Apply a known shift state to the tracking lifecycle: clock-in starts
 * tracking, clock-out stops it, and the persisted flag follows so restarts
 * and reboots land in the same state.
 */
export async function applyShiftState(employeeId: string, onShift: boolean): Promise<void> {
  if (onShift) {
    await setOnShiftFlag(true);
    await startTelemetry(employeeId).catch(() => false);
  } else {
    await setOnShiftFlag(false);
    await stopTelemetry().catch(() => {});
  }
}

/**
 * Reconcile tracking with the server's attendance state (used on launch,
 * login, and after the permission flow). When the server state can't be
 * fetched (offline), fall back to the persisted flag: mid-shift restarts
 * resume, post-clock-out restarts stay stopped.
 */
export async function reconcileTelemetryWithServer(employeeId: string): Promise<void> {
  const onShift = await fetchTodayOnShift(employeeId);
  if (onShift === null) {
    await resumeTelemetryIfPossible(employeeId);
    return;
  }
  await applyShiftState(employeeId, onShift);
}
