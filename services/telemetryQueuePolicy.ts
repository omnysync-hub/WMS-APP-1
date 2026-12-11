/**
 * Offline telemetry queue policy — pure helpers, no I/O, so the bounds
 * are unit-verifiable (scripts/check-offline-telemetry.ts).
 *
 * Client complaint 2026-12-11: offline mapping never appeared. One
 * root cause was here in spirit: the sync drain compacted queued
 * telemetry down to the newest ping and deleted the rest, so the
 * offline route was destroyed on the phone before it could sync.
 * The ERP now stores pings at capture time, so the whole backlog is
 * worth keeping — bounded, oldest-drop, so a phone offline for days
 * cannot grow the queue without limit on a cheap device.
 */

/**
 * Max queued telemetry ROWS per owner. A row is one foreground ping or
 * one background batch (chunked at TELEMETRY_BATCH_CHUNK points).
 * Foreground pings arrive every ~15 s moving / ~45 s stationary, so
 * 2,500 single-ping rows ≈ 10+ hours of continuous offline tracking —
 * a full shift with headroom. Beyond the cap the OLDEST rows drop:
 * the recent route matters more than the start of a multi-day backlog.
 */
export const MAX_QUEUED_TELEMETRY_ROWS = 2500;

/** Points per batch POST (ERP accepts up to 500). */
export const TELEMETRY_BATCH_CHUNK = 200;

/**
 * Telemetry drain retries before a row is dropped. Raised from 4: a
 * flaky reconnect (tunnel, lift, weak signal) must not burn the whole
 * backlog's chances in under a minute. Backoff caps at 5 minutes, so
 * 12 retries span roughly an hour of intermittent connectivity.
 */
export const TELEMETRY_MAX_RETRIES = 12;

/** Split points into upload-sized chunks, preserving order. */
export function chunkTelemetryPoints<T>(points: T[], size = TELEMETRY_BATCH_CHUNK): T[][] {
  if (size <= 0) return points.length ? [points] : [];
  const chunks: T[][] = [];
  for (let i = 0; i < points.length; i += size) {
    chunks.push(points.slice(i, i + size));
  }
  return chunks;
}

/**
 * Given queued telemetry row ids in insertion order (oldest first),
 * return the ids to drop so at most `cap` rows remain — always the
 * oldest, never the newest.
 */
export function telemetryRowsToDrop(
  rowIdsOldestFirst: string[],
  cap = MAX_QUEUED_TELEMETRY_ROWS
): string[] {
  if (rowIdsOldestFirst.length <= cap) return [];
  return rowIdsOldestFirst.slice(0, rowIdsOldestFirst.length - cap);
}

/** True for queue rows that carry telemetry (single ping or batch). */
export function isTelemetryEndpoint(endpoint: string): boolean {
  return endpoint.includes("/api/mobile/telemetry");
}
