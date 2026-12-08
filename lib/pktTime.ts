/**
 * Pakistan time (Asia/Karachi) display formatting for work data.
 *
 * A technician's phone can sit in any timezone (travel, a handset left on a
 * foreign locale), but attendance, job and tracking times are Pakistan
 * business times — they must render as Lahore time everywhere. Display-only:
 * these helpers never change stored values or comparisons.
 *
 * Uses Intl with an explicit timeZone (no new dependencies). Where a
 * runtime's Intl lacks timeZone support the formatter falls back to the
 * device zone rather than crashing.
 */

import { getServerTimeOffsetMs } from "@/services/sessionToken";

export const PKT_TIME_ZONE = "Asia/Karachi";

function asDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

function makeFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: PKT_TIME_ZONE, ...options });
  } catch {
    return new Intl.DateTimeFormat("en-US", options);
  }
}

const timeFormat = makeFormatter({ hour: "2-digit", minute: "2-digit", hour12: true });
const dateFormat = makeFormatter({ day: "2-digit", month: "short", year: "numeric" });
const dateTimeFormat = makeFormatter({
  day: "2-digit",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** "09:02 AM" — Pakistan time. Invalid input renders "—" instead of throwing. */
export function formatPktTime(value: Date | string | number): string {
  const d = asDate(value);
  // Hardening A4: Intl format() throws RangeError on an Invalid Date, and
  // these formatters sit in hot render paths (punch logs, request cards,
  // meter rows) — one malformed timestamp from the ERP used to crash-loop
  // the screen on every relaunch. Degrade to a dash, like pktDateKey does.
  if (Number.isNaN(d.getTime())) return "—";
  return timeFormat.format(d);
}

/** "28 Nov 2026" — Pakistan time. */
export function formatPktDate(value: Date | string | number): string {
  const d = asDate(value);
  if (Number.isNaN(d.getTime())) return "—";
  return dateFormat.format(d);
}

/** "28 Nov, 9:02 AM" — Pakistan time. */
export function formatPktDateTime(value: Date | string | number): string {
  const d = asDate(value);
  if (Number.isNaN(d.getTime())) return "—";
  return dateTimeFormat.format(d);
}

/**
 * Day-boundary helpers. The business runs on Pakistan calendar days, so
 * "today", "this week" and a record's date are decided by the PKT day key —
 * never by the device's own timezone. A day key is the "YYYY-MM-DD" string
 * of the Pakistan calendar day containing an instant; keys compare
 * lexicographically and shift with plain UTC arithmetic on the key itself.
 */

/**
 * "2026-11-28" — the Pakistan calendar day containing the instant ("" for an
 * invalid date).
 *
 * Hardening C12: computed arithmetically, NOT via Intl. Pakistan is a fixed
 * UTC+5 zone with no DST, so the PKT calendar day of an instant is exactly
 * the UTC calendar day of (instant + 5h). The old implementation depended
 * on Hermes' Intl formatToParts honouring timeZone — a runtime that lacks
 * formatToParts or silently ignores the zone would throw or quietly file
 * records under the device zone. Every day boundary in the app (attendance
 * classification, dashboard week, expense/meter dates) goes through here,
 * so this path must have zero runtime dependencies beyond Date itself.
 */
export function pktDateKey(value: Date | string | number): string {
  const date = asDate(value);
  if (Number.isNaN(date.getTime())) return "";
  const shifted = new Date(date.getTime() + 5 * 3_600_000);
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${month}-${day}`;
}

/** "2026-11-28" — today in Pakistan. */
export function pktTodayKey(): string {
  return pktDateKey(new Date());
}

/** True when the instant falls on the current Pakistan calendar day. */
export function isPktToday(value: Date | string | number): boolean {
  const key = pktDateKey(value);
  return key !== "" && key === pktTodayKey();
}

function keyToUtcMs(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function utcMsToKey(ms: number): string {
  const d = new Date(ms);
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${d.getUTCFullYear()}-${month}-${day}`;
}

/** Shift a "YYYY-MM-DD" day key by whole days (calendar arithmetic on the key — zone-free). */
export function addPktDays(key: string, days: number): string {
  return utcMsToKey(keyToUtcMs(key) + days * 86_400_000);
}

/** Day key of the Monday starting the Pakistan week that contains the instant. */
export function pktWeekStartKey(value: Date | string | number): string {
  const key = pktDateKey(value);
  if (!key) return "";
  const dow = new Date(keyToUtcMs(key)).getUTCDay(); // 0 = Sunday … 6 = Saturday, of that calendar day
  return addPktDays(key, -((dow + 6) % 7));
}

/**
 * Server-anchored "now" (hardening C8). The PKT helpers above convert an
 * instant correctly, but the instant itself comes from the device clock —
 * and cheap handsets routinely run hours or a day off (flat battery, no
 * NTP on a SIM-less phone), which silently mis-files punches, expenses and
 * meter readings. The API layer captures the ERP's HTTP `Date` header on
 * every response and stores the offset (see services/sessionToken.ts);
 * business timestamps that FILE data (punch time, expense date, meter
 * date) must be minted from serverNow(), never from `new Date()` directly.
 * Display formatting keeps using the device instant — it is the same
 * instant either way once the offset is applied at filing time.
 */
export function serverNow(): Date {
  return new Date(Date.now() + getServerTimeOffsetMs());
}

/** "2026-11-28" — today in Pakistan by the server's clock. For filing dates. */
export function pktServerTodayKey(): string {
  return pktDateKey(serverNow());
}

/** Absolute device-clock skew vs the server, in ms (0 until first response). */
export function deviceClockSkewMs(): number {
  return Math.abs(getServerTimeOffsetMs());
}
