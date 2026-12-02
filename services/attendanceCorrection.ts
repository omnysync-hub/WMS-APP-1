import { apiRequest } from "@/services/api";

/**
 * Punch-correction requests (client batch 2026-12-01, item B3).
 *
 * DESIGN — the original punch is NEVER overwritten or edited:
 * a correction is a NEW, flagged request that references the original log
 * (`originalLogId`). The office reviews it in the ERP; only an approved
 * correction should affect payroll/attendance reporting, and the original
 * record stays untouched either way.
 *
 * ERP STATUS (re-verified 2026-12-02 against ERP c64aef9, full audit
 * Section B): the endpoint below EXISTS and is deployed — POST creates an
 * AttendanceCorrectionRequest (201, status "pending", flaggedForReview,
 * one pending per punch → 409, self-only, reason mandatory, mocked/sloppy
 * GPS flagged with the same rules as a punch); GET/PATCH serve the HR
 * review queue under `hrm.attendance`. ATTENDANCE_CORRECTION_ENABLED is
 * therefore true. The app has no self-service status read-back: the GET
 * is HR-only, so a technician cannot see the decision in-app (documented
 * in the audit report as an ERP-side gap, not an app bug).
 *
 *   POST /api/attendance/corrections   (mobile Bearer, self only)
 *   body: { employeeId, originalLogId, requestedPunchType, reason,
 *           lat, lng, accuracy, mocked, timestamp, deviceId }
 */
export const ATTENDANCE_CORRECTION_ENABLED = true;

export interface PunchCorrectionInput {
  employeeId: string;
  /** The punch being corrected — referenced, never modified. */
  originalLogId: string;
  requestedPunchType: "CHECK_IN" | "CHECK_OUT";
  /** Mandatory — the server must reject an empty reason too. */
  reason: string;
  lat: number;
  lng: number;
  /** True accuracy radius (m) of the correction fix; null when unreported. */
  accuracy: number | null;
  /** OS mock-location flag for the correction fix (GPS integrity). */
  mocked: boolean;
  timestamp: string;
  deviceId: string;
}

export async function requestPunchCorrection(input: PunchCorrectionInput) {
  if (!ATTENDANCE_CORRECTION_ENABLED) {
    throw new Error(
      "Correction requests are not available yet — the office system does not support them. Ask your manager to fix the punch in the software."
    );
  }
  if (!input.reason.trim()) {
    throw new Error("Give a reason for the correction.");
  }
  return apiRequest({
    method: "POST",
    url: "/api/attendance/corrections",
    data: input,
    // A correction is a reviewed request, not proof-of-presence at replay
    // time — but it must never be silently re-sent as a fresh request
    // either, so it is not queued offline.
    offlineQueue: false,
  });
}
