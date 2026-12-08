import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Mounted ONCE, from the tabs layout (audit P1 — it used to also be
 * mounted by the Requests tab, doubling the invalidation loop). This is
 * the single background invalidation driver; the underlying fetches go
 * through the services funnel (fetchFunnel), so an invalidation inside
 * the TTL window costs no network round-trip.
 * The real watch/ringtone runs globally from app/_layout (dispatch watcher).
 */
export function useLiveRequestsStream(employeeId?: string | null, enabled = true) {
  const qc = useQueryClient();
  const started = useRef(false);

  useEffect(() => {
    if (!employeeId || !enabled) return;
    started.current = true;
    const poll = setInterval(() => {
      qc.invalidateQueries({ queryKey: ["requests", employeeId] });
      qc.invalidateQueries({ queryKey: ["jobs"] });
    }, 60_000);
    return () => clearInterval(poll);
  }, [employeeId, enabled, qc]);
}
