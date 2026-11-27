import axios from "axios";
import * as SecureStore from "expo-secure-store";
import {
  getStoredApiUrl,
  TOKEN_KEY,
  EMPLOYEE_KEY,
  apiErrorMessage,
} from "@/services/api";
import { workshopRoleFor, type ErpEmployee } from "@/lib/workshop";

/**
 * Bike fuel-meter readings client.
 *
 * Deliberately standalone (its own axios instance) so the meter feature
 * does not require edits to the shared services/api.ts: it mirrors that
 * file's auth contract exactly — Bearer mobile token from SecureStore,
 * with the x-actor-* fallback identity headers the workshops middleware
 * accepts when no token is present.
 *
 * Server: POST/GET /api/workshops/meter-readings (ERP).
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
  distanceKm: number | null;
  missing: MeterPeriod[];
}

const LAST_BIKE_KEY = "wms_bikes_last_meter_bike";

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

async function meterClient() {
  const baseURL = await getStoredApiUrl();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    const [token, rawEmployee] = await Promise.all([
      SecureStore.getItemAsync(TOKEN_KEY),
      SecureStore.getItemAsync(EMPLOYEE_KEY),
    ]);
    if (token) headers.Authorization = `Bearer ${token}`;
    if (rawEmployee) {
      const emp = JSON.parse(rawEmployee) as ErpEmployee;
      headers["x-actor-role"] = workshopRoleFor(emp);
      if (emp.name && /^[\x20-\x7E]+$/.test(emp.name)) {
        headers["x-actor-name"] = emp.name;
      }
      headers["x-actor-id"] = emp.id;
    }
  } catch {
    // request proceeds unauthenticated; the server will respond accordingly
  }
  return axios.create({ baseURL, timeout: 30000, headers });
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
    const client = await meterClient();
    const res = await client.post("/api/workshops/meter-readings", input);
    return res.data?.data as MeterReading;
  },

  /**
   * Readings for one day (YYYY-MM-DD). For riders the server returns only
   * their own submissions; reviewers (manager/admin) get every bike.
   */
  async listForDate(
    date: string,
    bikeRegNo?: string
  ): Promise<{ readings: MeterReading[]; bikes: MeterBikeDay[] }> {
    const client = await meterClient();
    const res = await client.get("/api/workshops/meter-readings", {
      params: { date, ...(bikeRegNo ? { bikeRegNo } : {}) },
    });
    return {
      readings: (res.data?.data ?? []) as MeterReading[],
      bikes: (res.data?.bikes ?? []) as MeterBikeDay[],
    };
  },
};

export { apiErrorMessage };
