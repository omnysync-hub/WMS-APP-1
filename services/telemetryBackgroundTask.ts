/**
 * Background location task — must be imported once at app startup (see app/_layout.tsx).
 * Sends telemetry via the same API + offline queue as foreground pings.
 */
import * as TaskManager from "expo-task-manager";
import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import * as Battery from "expo-battery";
import { api } from "@/services/api";
import { chunkTelemetryPoints } from "@/services/telemetryQueuePolicy";
import {
  KEY_ON_SHIFT,
  KEY_TELEMETRY_EMPLOYEE,
  TELEMETRY_MOVING_SPEED_MS,
  TELEMETRY_TASK_NAME,
} from "@/constants/location";

/**
 * On-shift flag (SecureStore). Tracking is on-shift only: set at clock-in,
 * cleared at clock-out / when the server reports off-shift. The background
 * task consults it before sending anything, so a task that outlives its
 * shift (OS restart race, missed stop) goes silent instead of pinging.
 */
export async function getOnShiftFlag(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(KEY_ON_SHIFT)) === "1";
  } catch {
    return false;
  }
}

export async function setOnShiftFlag(on: boolean): Promise<void> {
  try {
    if (on) {
      await SecureStore.setItemAsync(KEY_ON_SHIFT, "1");
    } else {
      await SecureStore.deleteItemAsync(KEY_ON_SHIFT);
    }
  } catch {
    /* storage unavailable — server gate still enforces the rule */
  }
}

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

function buildPingPayload(
  loc: Location.LocationObject,
  source: string,
  batteryLevel: number | null
) {
  const speed = loc.coords.speed ?? 0;
  return {
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    // The fix's TRUE accuracy radius (null when the OS reported none —
    // never a fabricated 0) and the OS mocked flag. The ERP stores both
    // per ping and refuses to let sloppy/mocked fixes move the live pin.
    accuracy: loc.coords.accuracy ?? null,
    mocked: loc.mocked ?? false,
    ...(batteryLevel != null ? { batteryLevel } : {}),
    isMoving: speed > TELEMETRY_MOVING_SPEED_MS,
    speed,
    source,
    // Capture time — the ERP stores the ping at this instant, so an
    // offline backlog replays as the route it actually was.
    timestamp: new Date(loc.timestamp || Date.now()).toISOString(),
  };
}

export async function sendLocationPing(
  employeeId: string,
  loc: Location.LocationObject,
  source = "mobile_gps"
) {
  const batteryLevel = await readBattery01();
  const res = (await api.sendTelemetry({
    employeeId,
    ...buildPingPayload(loc, source, batteryLevel),
  })) as { isShiftActive?: boolean; queued?: boolean } | undefined;

  // Server says off shift (e.g. clock-out happened on another surface, or
  // this device missed it): honour it immediately — clear the flag and stop
  // tracking. A queued/offline response carries no verdict and is ignored.
  if (res && !res.queued && res.isShiftActive === false) {
    await setOnShiftFlag(false);
    try {
      const { stopTelemetry } = await import("@/services/telemetryService");
      await stopTelemetry();
    } catch {
      /* stop is best-effort; the flag already blocks further pings */
    }
  }
}

/**
 * Send EVERY point of a deferred background batch, chunked. Offline,
 * each chunk queues as one durable row and replays on reconnect; the
 * ERP stores points at capture time, so the offline route fills in
 * after the fact instead of only the freshest point surviving.
 */
export async function sendLocationPings(
  employeeId: string,
  locations: Location.LocationObject[],
  source = "mobile_gps_bg"
) {
  if (locations.length === 1) {
    await sendLocationPing(employeeId, locations[0], source);
    return;
  }
  const batteryLevel = await readBattery01();
  const points = locations.map((loc) => buildPingPayload(loc, source, batteryLevel));
  for (const chunk of chunkTelemetryPoints(points)) {
    const res = (await api.sendTelemetryBatch({
      employeeId,
      pings: chunk,
    })) as { isShiftActive?: boolean; queued?: boolean } | undefined;
    if (res && !res.queued && res.isShiftActive === false) {
      await setOnShiftFlag(false);
      try {
        const { stopTelemetry } = await import("@/services/telemetryService");
        await stopTelemetry();
      } catch {
        /* flag already blocks further pings */
      }
      return;
    }
  }
}

TaskManager.defineTask(TELEMETRY_TASK_NAME, async ({ data, error }) => {
  if (error) return;
  let employeeId = inMemoryEmployeeId;
  if (!employeeId) {
    employeeId = await SecureStore.getItemAsync(KEY_TELEMETRY_EMPLOYEE);
    if (employeeId) inMemoryEmployeeId = employeeId;
  }
  if (!employeeId) return;

  // On-shift only: no flag → no pings, no piggyback work. The flag is the
  // local source of truth between reconciliations (launch/login/punch).
  if (!(await getOnShiftFlag())) return;

  const locations = (data as { locations?: Location.LocationObject[] } | undefined)
    ?.locations;
  if (!locations?.length) return;

  // Every point of a (possibly deferred) batch is sent: the ERP stores
  // pings at capture time now, so older batch points land at their real
  // times and the offline route survives (client complaint 2026-12-11).
  // Offline, the batch queues durably and replays on reconnect.
  try {
    await sendLocationPings(employeeId, locations, "mobile_gps_bg");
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
