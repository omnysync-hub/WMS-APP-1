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
