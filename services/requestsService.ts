import { api } from "@/services/api";
import { funnelFetch, invalidateFunnel } from "@/services/fetchFunnel";
import type { DispatchRequest } from "@/types";

/**
 * Funnelled like fetchJobs (audit P1): the dispatch watcher, the tabs
 * layout stream and the Requests/Jobs screens all share one in-flight
 * promise and a ~45s TTL instead of each polling the endpoint directly.
 */
export async function fetchRequests(technicianId: string) {
  return funnelFetch(`requests:${technicianId}`, async () => {
    const { data } = await api.getRequests(technicianId);
    // Hardening A5: guarantee the array — a non-array `requests` field
    // (error body, renamed field) used to reach the list as-is and crash
    // the render on .map.
    return {
      requests: (Array.isArray(data?.requests) ? data.requests : []) as DispatchRequest[],
      unreadCount: (typeof data?.unreadCount === "number" ? data.unreadCount : 0) as number,
    };
  });
}

export async function respondToRequest(
  requestId: string,
  payload: {
    employeeId: string;
    actionStatus: "accepted" | "rejected" | "acknowledged";
    notes?: string;
    etaMinutes?: number;
  }
) {
  try {
    const { data } = await api.respondRequest(requestId, payload);
    return data;
  } finally {
    invalidateFunnel("requests:");
    invalidateFunnel("jobs:");
  }
}
