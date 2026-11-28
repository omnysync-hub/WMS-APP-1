/**
 * Background location task — must be imported once at app startup (see app/_layout.tsx).
 * Sends telemetry via the same API + offline queue as foreground pings.
 */
import * as TaskManager from "expo-task-manager";
import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import * as Battery from "expo-battery";
import { api } from "@/services/api";
import {
  KEY_TELEMETRY_EMPLOYEE,
  TELEMETRY_MOVING_SPEED_MS,
  TELEMETRY_TASK_NAME,
} from "@/constants/location";

/**
 * Battery as a 0..1 fraction — the ERP's storage format (its web UI and
 * surveillance map convert fraction → %). Returns null when the level is
 * genuinely unknown so callers OMIT the field instead of reporting a
 * fabricated 100%.
 */
async function readBattery01(): Promise<number | null> {
  try {
    const level = await Battery.getBatteryLevelAsync();
    if (level == null || level < 0) return null;
    return Math.min(1, Math.max(0, level));
  } catch {
    return null;
  }
}

let inMemoryEmployeeId: string | null = null;
let lastDispatchCheckAt = 0;

export function setCachedTelemetryEmployee(id: string | null) {
  inMemoryEmployeeId = id;
}

export async function sendLocationPing(
  employeeId: string,
  loc: Location.LocationObject,
  source = "mobile_gps"
) {
  const speed = loc.coords.speed ?? 0;
  const isMoving = speed > TELEMETRY_MOVING_SPEED_MS;
  const batteryLevel = await readBattery01();
  await api.sendTelemetry({
    employeeId,
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    accuracy: loc.coords.accuracy ?? 0,
    ...(batteryLevel != null ? { batteryLevel } : {}),
    isMoving,
    speed,
    source,
    timestamp: new Date(loc.timestamp || Date.now()).toISOString(),
  });
}

TaskManager.defineTask(TELEMETRY_TASK_NAME, async ({ data, error }) => {
  if (error) return;
  let employeeId = inMemoryEmployeeId;
  if (!employeeId) {
    employeeId = await SecureStore.getItemAsync(KEY_TELEMETRY_EMPLOYEE);
    if (employeeId) inMemoryEmployeeId = employeeId;
  }
  if (!employeeId) return;

  const locations = (data as { locations?: Location.LocationObject[] } | undefined)
    ?.locations;
  if (!locations?.length) return;

  // Only the freshest point of a (possibly deferred) batch is sent: the ERP
  // stamps pings with receipt time, so replaying older batch points would
  // write them at the wrong time. The live position stays exact.
  const loc = locations[locations.length - 1];
  try {
    await sendLocationPing(employeeId, loc, "mobile_gps_bg");
  } catch {
    // offlineQueue / next update retries
  }

  // Piggyback: while GPS is alive, also check for new job assigns and ring locally
  // (covers many "app closed" cases when FCM/push is not configured yet).
  // Throttled to at most once a minute — GPS batches arrive far more often
  // than dispatch state changes, and each check refetches jobs + requests.
  const nowMs = Date.now();
  if (nowMs - lastDispatchCheckAt >= 60_000) {
    lastDispatchCheckAt = nowMs;
    try {
      const { checkAndAlertNewDispatches } = await import("@/services/jobDispatchWatcher");
      await checkAndAlertNewDispatches(employeeId);
    } catch {
      /* ignore */
    }
  }
});

export async function isTelemetryTaskRegistered(): Promise<boolean> {
  return TaskManager.isTaskRegisteredAsync(TELEMETRY_TASK_NAME);
}
