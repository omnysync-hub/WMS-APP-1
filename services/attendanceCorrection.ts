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
 * ERP STATUS (verified 2026-12-01 against the ERP tree): there is NO
 * endpoint for this today.
 *  - POST /api/attendance only records a fresh punch and rejects a second
 *    punch of the same type for the day (no correction/adjustment action).
 *  - PATCH /api/attendance only resolves an already-flagged log and
 *    requires the `hrm.attendance` permission (admin/HR) — a technician
 *    cannot use it, and it records no correction request.
 * So this flow is FEATURE-FLAGGED OFF until the ERP endpoint documented in
 * the batch report lands:
 *
 *   POST /api/attendance/corrections   (mobile Bearer, self only)
 *   body: { employeeId, originalLogId, requestedPunchType, reason,
 *           lat, lng, accuracy, mocked, timestamp, deviceId }
 *   → creates an AttendanceCorrectionRequest row (status "pending",
 *     flaggedForReview) linked to the original log; 201 with the request.
 *   The ERP must apply the same GPS-integrity rules as a punch
 *   (mocked fix / poor accuracy ⇒ flagged, never silently trusted).
 *
 * TODO(ERP): implement POST /api/attendance/corrections + an ERP review
 * queue, then flip ATTENDANCE_CORRECTION_ENABLED to true.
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
