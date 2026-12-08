import axios from "axios";
import { distanceMeters } from "@/lib/geofence";
import { asStr } from "@/lib/coerce";
import { pktDateKey, pktTodayKey } from "@/lib/pktTime";
import { api } from "@/services/api";
import { funnelFetch, invalidateFunnel } from "@/services/fetchFunnel";
import { getDeviceIdentity } from "@/services/deviceIdentity";
import type {
  AttendanceLog,
  AttendanceSubmitPayload,
  AttendanceSubmitResult,
  GeofenceZone,
} from "@/types";

export async function getStableDeviceId(): Promise<string> {
  return (await getDeviceIdentity()).deviceId;
}

export async function fetchGeofenceZones(employeeId?: string): Promise<GeofenceZone[]> {
  const { data } = await api.getGeofenceZones(true, employeeId);
  return (Array.isArray(data?.zones) ? data.zones : []) as GeofenceZone[];
}

/**
 * Hardening A6: the check-out classification used to be copy-pasted in
 * three places, each calling .toLowerCase() on fields the ERP payload
 * doesn't guarantee are strings at runtime (a JSON-number `type` crashed
 * the render). One implementation, coerced through asStr.
 */
export function isCheckOutLog(log: AttendanceLog): boolean {
  const notes = asStr(log.notes);
  return Boolean(
    notes.includes("[CHECK_OUT]") ||
      asStr(log.type).toLowerCase() === "check_out" ||
      notes.toLowerCase().includes("check out") ||
      notes.toLowerCase().includes("clock out")
  );
}

export async function fetchAttendance(employeeId: string): Promise<AttendanceLog[]> {
  // Hardening B19: funnelled like jobs/requests — the attendance tab,
  // the location gate and the on-shift checks used to each hit the API
  // directly; concurrent consumers now share one fetch, and a punch
  // invalidates the key (submitAttendancePunch below).
  return funnelFetch(`attendance:${employeeId}`, async () => {
    const { data } = await api.getAttendanceHistory(employeeId);
    const raw: unknown = Array.isArray(data)
      ? data
      : data?.logs ?? data?.attendance ?? data?.data;
    return (Array.isArray(raw) ? raw : []) as AttendanceLog[];
  });
}

/**
 * Is the technician on shift right now, per the server's attendance record?
 * Uses the exact classification the attendance screen renders: today's
 * latest punch decides — a punch exists and it is not a check-out → on
 * shift; no punch today or latest is a check-out → off shift.
 * "Today" is the Pakistan calendar day — the same day boundary the server
 * classifies punches by — never the device's own timezone.
 * Returns null when the state can't be fetched (offline) so callers can
 * fall back to their persisted state instead of guessing.
 */
export async function fetchTodayOnShift(employeeId: string): Promise<boolean | null> {
  try {
    const logs = await fetchAttendance(employeeId);
    const todayKey = pktTodayKey();
    const today = logs
      .filter((l) => pktDateKey(l.timestamp) === todayKey)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const latest = today[0];
    if (!latest) return false;
    return !isCheckOutLog(latest);
  } catch {
    return null;
  }
}

export { distanceMeters } from "@/lib/geofence";

export type NearestZoneResult = {
  zone: GeofenceZone;
  distanceM: number;
  within: boolean;
};

export function findNearestZone(
  lat: number,
  lng: number,
  zones: GeofenceZone[]
): NearestZoneResult | null {
  if (!zones.length) return null;
  let best: NearestZoneResult | null = null;
  for (const zone of zones) {
    const distanceM = distanceMeters(lat, lng, zone.lat, zone.lng);
    if (!best || distanceM < best.distanceM) {
      best = {
        zone,
        distanceM,
        within: distanceM <= zone.radiusMeters,
      };
    }
  }
  return best;
}

/**
 * Submit punch. Punches are proof-of-presence and are NEVER queued for later
 * replay (api.punchAttendance sets offlineQueue: false; the sync drain also
 * discards any legacy queued punch rows). On HTTP 400, surfaces backend body
 * (status/code/message).
 */
export async function submitAttendancePunch(
  payload: AttendanceSubmitPayload
): Promise<AttendanceSubmitResult> {
  try {
    const data = (await api.punchAttendance(payload)) as AttendanceSubmitResult;
    if (data?.queued) {
      return {
        status: "accepted",
        code: "QUEUED_OFFLINE",
        message: "No connectivity — check-in queued for sync.",
        queued: true,
      };
    }
    return data;
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response?.data) {
      const body = err.response.data as AttendanceSubmitResult;
      if (body?.status === "rejected" || body?.code || body?.message) {
        return {
          status: "rejected",
          code: body.code || "REJECTED",
          message: body.message || "Attendance rejected.",
          flaggedForReview: body.flaggedForReview,
          flagReason: body.flagReason,
        };
      }
    }
    throw err;
  } finally {
    // Hardening B19: a punch changes the attendance record — never let
    // the funnel serve the pre-punch list to the next reader.
    invalidateFunnel(`attendance:${payload.employeeId}`);
  }
}
