/**
 * Pinpoint one-shot GPS capture for proof-of-presence moments (attendance
 * punches, job actions). Telemetry streaming has its own continuous watch;
 * this helper is for single captures that must be as accurate as the phone
 * can make them.
 *
 * Strategy: ask the OS for a BestForNavigation fix. If that fix is already
 * tight (accuracy ≤ TARGET), use it immediately. Otherwise keep listening
 * briefly — GPS fixes typically converge within a few seconds of a cold
 * start — and return the BEST fix seen when either the target is met or the
 * time budget runs out. The returned fix always carries its TRUE accuracy
 * radius and mocked flag: callers send them to the ERP verbatim and never
 * strip or "improve" them.
 */
import * as Location from "expo-location";

/** A fix at or under this radius (metres) counts as pinpoint — stop waiting. */
export const PINPOINT_TARGET_ACCURACY_M = 30;
/** Total time budget for one pinpoint capture (ms). */
export const PINPOINT_TIMEOUT_MS = 4000;

function accuracyOf(loc: Location.LocationObject): number {
  const a = loc.coords.accuracy;
  return a == null || a < 0 ? Number.POSITIVE_INFINITY : a;
}

export interface PinpointOptions {
  targetAccuracyM?: number;
  timeoutMs?: number;
}

/**
 * Capture the best GPS fix obtainable within the time budget.
 * Resolves to null only when no fix could be obtained at all (GPS off,
 * permission revoked mid-flight, OS error) — callers decide their fallback.
 */
export async function getPinpointFix(
  opts: PinpointOptions = {}
): Promise<Location.LocationObject | null> {
  const target = opts.targetAccuracyM ?? PINPOINT_TARGET_ACCURACY_M;
  const timeoutMs = opts.timeoutMs ?? PINPOINT_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;

  let best: Location.LocationObject | null = null;
  const consider = (loc: Location.LocationObject) => {
    if (!best || accuracyOf(loc) < accuracyOf(best)) best = loc;
  };

  try {
    // Hard timeout on the first fix too: getCurrentPositionAsync can hang
    // indefinitely indoors/with GPS off, and the budget below only started
    // after it resolved — a punch could spin forever with no way out.
    const first = await Promise.race([
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.BestForNavigation,
      }),
      new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), Math.max(500, deadline - Date.now()))
      ),
    ]);
    if (first) {
      consider(first);
      if (accuracyOf(first) <= target) return first;
    }
  } catch {
    /* fall through to the watch — it may still deliver a fix */
  }

  const remaining = deadline - Date.now();
  if (remaining <= 0) return best;

  return await new Promise<Location.LocationObject | null>((resolve) => {
    let sub: Location.LocationSubscription | null = null;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sub?.remove();
      resolve(best);
    };
    const timer = setTimeout(finish, remaining);
    Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 500,
        distanceInterval: 0,
      },
      (loc) => {
        consider(loc);
        if (accuracyOf(loc) <= target) finish();
      }
    )
      .then((s) => {
        if (settled) {
          s.remove();
        } else {
          sub = s;
        }
      })
      .catch(() => finish());
  });
}

/**
 * The wire fields every location-bearing payload (ping, punch, job action)
 * sends alongside lat/lng: the fix's true accuracy radius in metres (null
 * when the OS reported none — never a fabricated 0) and the OS mocked flag.
 */
export function fixWireFields(loc: Location.LocationObject): {
  accuracy: number | null;
  mocked: boolean;
} {
  return {
    accuracy: loc.coords.accuracy ?? null,
    // SDK 57: the mocked flag lives on the LocationObject (Android only;
    // undefined elsewhere → false).
    mocked: loc.mocked ?? false,
  };
}
