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

/** "09:02 AM" — Pakistan time. */
export function formatPktTime(value: Date | string | number): string {
  return timeFormat.format(asDate(value));
}

/** "28 Nov 2026" — Pakistan time. */
export function formatPktDate(value: Date | string | number): string {
  return dateFormat.format(asDate(value));
}

/** "28 Nov, 9:02 AM" — Pakistan time. */
export function formatPktDateTime(value: Date | string | number): string {
  return dateTimeFormat.format(asDate(value));
}

/**
 * Day-boundary helpers. The business runs on Pakistan calendar days, so
 * "today", "this week" and a record's date are decided by the PKT day key —
 * never by the device's own timezone. A day key is the "YYYY-MM-DD" string
 * of the Pakistan calendar day containing an instant; keys compare
 * lexicographically and shift with plain UTC arithmetic on the key itself.
 */

const dayKeyFormat = makeFormatter({ year: "numeric", month: "2-digit", day: "2-digit" });

/** "2026-11-28" — the Pakistan calendar day containing the instant ("" for an invalid date). */
export function pktDateKey(value: Date | string | number): string {
  const date = asDate(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = dayKeyFormat.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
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
