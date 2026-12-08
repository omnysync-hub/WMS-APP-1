/**
 * Shared fetch funnel (audit P1).
 *
 * The jobs/requests payloads used to be re-fetched constantly by three
 * overlapping mechanisms — the dispatch watcher's direct 30s/SSE/foreground
 * fetches (bypassing React Query), a 60s invalidation hook mounted twice,
 * and each screen's own query — and every fetch also rewrote up to 200
 * jobs into SQLite. On the cheap phones the technicians use, that
 * recurring network + JSON-parse + SQLite burst all day is a prime
 * "app hangs" mechanism.
 *
 * This funnel gives every consumer ONE shared path: concurrent calls for
 * the same key share a single in-flight promise, and a completed fetch is
 * reused for a short TTL window. The app's own mutations invalidate the
 * affected keys explicitly (see jobsService/requestsService), so a
 * mutation is never hidden by the TTL.
 */

const TTL_MS = 45_000;

type Entry = {
  promise: Promise<unknown>;
  fetchedAt: number;
};

const entries = new Map<string, Entry>();

export function funnelFetch<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const existing = entries.get(key);
  if (existing && now - existing.fetchedAt < TTL_MS) {
    return existing.promise as Promise<T>;
  }
  const promise = fetcher();
  const entry: Entry = { promise: promise as Promise<unknown>, fetchedAt: now };
  entries.set(key, entry);
  // A failed fetch must not poison the TTL window — the next caller retries.
  promise.catch(() => {
    if (entries.get(key) === entry) entries.delete(key);
  });
  return promise;
}

/** Drop every cached entry whose key starts with `prefix` (e.g. "jobs:"). */
export function invalidateFunnel(prefix: string) {
  for (const key of [...entries.keys()]) {
    if (key.startsWith(prefix)) entries.delete(key);
  }
}
