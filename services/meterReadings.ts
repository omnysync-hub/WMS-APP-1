import * as SecureStore from "expo-secure-store";
import { apiRequest } from "@/services/api";
import { describeApiError } from "@/services/apiErrors";

/**
 * Bike fuel-meter readings client (Field Companion).
 *
 * Thin wrapper over the shared apiClient (via apiRequest): identity comes
 * ONLY from the signed mobile Bearer token that services/api.ts attaches
 * itself — no x-actor-* headers here (the server strips those anyway).
 *
 * Server: POST/GET /api/workshops/meter-readings (ERP). A technician's
 * token passes the workshops gates (technician → workshop mechanic) and
 * GET is scoped server-side to the technician's own readings.
 */

export type MeterPeriod = "morning" | "afternoon";

export interface MeterReading {
  id: string;
  bikeRegNo: string;
  employeeId: string;
  readingDate: string;
  period: MeterPeriod;
  odometerKm: number;
  photo: string;
  createdAt: string;
  employee?: { id: string; name: string } | null;
}

export interface MeterBikeDay {
  bikeRegNo: string;
  morning: MeterReading | null;
  afternoon: MeterReading | null;
  /** Effective starting km: the morning reading, or yesterday's ending
   *  reading carried forward when no morning reading exists yet. */
  startKm: number | null;
  carriedStartKm: number | null;
  distanceKm: number | null;
  petrolRatePerKm: number | null;
  petrolAmount: number | null;
  missing: MeterPeriod[];
}

/**
 * The bike HR assigned to this technician in the ERP (HRM → Assets),
 * returned by the meter-readings GET. `registration` is the plate to
 * pre-fill; it is null when the assigned asset carries no recorded
 * registration (the rider then types it, exactly as before). The whole
 * object is null when no bike/vehicle asset is assigned.
 */
export interface AssignedBike {
  registration: string | null;
  name: string;
  tag: string;
  category: string;
}

const LAST_BIKE_KEY = "wms_last_meter_bike";

/** The bike reg no this rider used last time, so they don't retype it daily. */
export async function getLastMeterBike(): Promise<string> {
  try {
    return (await SecureStore.getItemAsync(LAST_BIKE_KEY)) || "";
  } catch {
    return "";
  }
}

export async function setLastMeterBike(bikeRegNo: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(LAST_BIKE_KEY, bikeRegNo);
  } catch {
    // non-fatal: the rider can retype it next time
  }
}

export const MeterReadingsApi = {
  /** Submit one reading. readingDate defaults server-side to today (PKT). */
  async submit(input: {
    bikeRegNo: string;
    period: MeterPeriod;
    odometerKm: number;
    photo: string;
    readingDate?: string;
  }): Promise<MeterReading> {
    const res = await apiRequest<{ data: MeterReading }>({
      method: "post",
      url: "/api/workshops/meter-readings",
      data: input,
    });
    return res.data;
  },

  /**
   * Readings for one day (YYYY-MM-DD). For riders the server returns only
   * their own submissions; reviewers (manager/admin) get every bike.
   */
  async listForDate(
    date: string,
    bikeRegNo?: string
  ): Promise<{
    readings: MeterReading[];
    bikes: MeterBikeDay[];
    /** Yesterday's ending reading per bike — today's starting reading,
     *  pre-filled into the morning form (still editable by the rider). */
    suggestedStarts: Record<string, number>;
    /** The bike HR assigned to the signed-in technician (HRM → Assets),
     *  or null when none is assigned. */
    assignedBike: AssignedBike | null;
  }> {
    const res = await apiRequest<{
      data?: MeterReading[];
      bikes?: MeterBikeDay[];
      suggestedStarts?: Record<string, number>;
      assignedBike?: AssignedBike | null;
    }>({
      method: "get",
      url: "/api/workshops/meter-readings",
      params: { date, ...(bikeRegNo ? { bikeRegNo } : {}) },
    });
    return {
      readings: res.data ?? [],
      bikes: res.bikes ?? [],
      suggestedStarts: res.suggestedStarts ?? {},
      assignedBike: res.assignedBike ?? null,
    };
  },
};

/** Plain-language message for a failed meter request. */
export function meterErrorMessage(err: unknown, fallback: string): string {
  const msg = describeApiError(err);
  return msg && msg !== "Something went wrong. Try again." ? msg : fallback;
}
