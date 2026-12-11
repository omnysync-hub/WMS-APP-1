/**
 * Platform-free self-check for the offline telemetry queue policy.
 * Run: npx tsx scripts/check-offline-telemetry.ts
 */
import {
  chunkTelemetryPoints,
  telemetryRowsToDrop,
  isTelemetryEndpoint,
  MAX_QUEUED_TELEMETRY_ROWS,
  TELEMETRY_BATCH_CHUNK,
  TELEMETRY_MAX_RETRIES,
} from "../services/telemetryQueuePolicy";

let passed = 0;
function check(name: string, cond: boolean) {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
}

// Chunking preserves order and bounds chunk size.
const points = Array.from({ length: 450 }, (_, i) => i);
const chunks = chunkTelemetryPoints(points);
check("450 points -> 3 chunks", chunks.length === 3);
check("chunk sizes bounded", chunks.every((c) => c.length <= TELEMETRY_BATCH_CHUNK));
check(
  "order preserved across chunks",
  chunks.flat().every((v, i) => v === i)
);
check("empty -> no chunks", chunkTelemetryPoints([]).length === 0);
check("single point -> one chunk", chunkTelemetryPoints([7]).length === 1);

// Queue bound: oldest drop, newest always kept.
const ids = Array.from({ length: MAX_QUEUED_TELEMETRY_ROWS + 5 }, (_, i) => `row-${i}`);
const drop = telemetryRowsToDrop(ids);
check("over cap drops exactly the excess", drop.length === 5);
check("dropped rows are the oldest", drop[0] === "row-0" && drop[4] === "row-4");
check(
  "newest row never dropped",
  !drop.includes(`row-${MAX_QUEUED_TELEMETRY_ROWS + 4}`)
);
check(
  "at cap drops nothing",
  telemetryRowsToDrop(ids.slice(0, MAX_QUEUED_TELEMETRY_ROWS)).length === 0
);
check("under cap drops nothing", telemetryRowsToDrop(["a", "b"]).length === 0);

// Endpoint classification.
check("telemetry endpoint recognised", isTelemetryEndpoint("/api/mobile/telemetry"));
check("work endpoint not telemetry", !isTelemetryEndpoint("/api/jobs/123"));
check("retry ceiling spans a flaky reconnect", TELEMETRY_MAX_RETRIES >= 10);

console.log(`offline telemetry queue policy ok (${passed} checks)`);
