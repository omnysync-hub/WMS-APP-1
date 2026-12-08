import { api } from "@/services/api";
import { funnelFetch, invalidateFunnel } from "@/services/fetchFunnel";
import type { LeaveBalance, LeaveRequest } from "@/types";

type LeaveHoliday = { id: string; name: string; date: string };

/**
 * Hardening A5: the old fetchLeaves returned the raw axios payload with a
 * bare cast — an ERP error body or a renamed field made `requests`
 * undefined/non-array and the leaves screens crashed on `.map`/`.find`.
 * Normalise at the service boundary (the essService/attendanceService
 * pattern): the resolved shape is ALWAYS `{ requests: LeaveRequest[] }`.
 * Hardening B19: routed through the shared funnel like jobs/requests,
 * with explicit invalidation when a leave is applied.
 */
export async function fetchLeaves(employeeId: string): Promise<{
  requests: LeaveRequest[];
  balances: Record<string, LeaveBalance>;
  holidays: LeaveHoliday[];
}> {
  return funnelFetch(`leaves:${employeeId}`, async () => {
    const { data } = await api.getLeaves(employeeId);
    const raw: unknown = Array.isArray(data)
      ? data
      : (data as { requests?: unknown; leaves?: unknown } | null)?.requests ??
        (data as { leaves?: unknown } | null)?.leaves;
    const balancesRaw = (data as { balances?: unknown } | null)?.balances;
    const holidaysRaw = (data as { holidays?: unknown } | null)?.holidays;
    return {
      requests: (Array.isArray(raw) ? raw : []) as LeaveRequest[],
      balances:
        balancesRaw && typeof balancesRaw === "object" && !Array.isArray(balancesRaw)
          ? (balancesRaw as Record<string, LeaveBalance>)
          : {},
      holidays: (Array.isArray(holidaysRaw) ? holidaysRaw : []) as LeaveHoliday[],
    };
  });
}

export async function applyLeave(payload: {
  employeeId: string;
  leaveTypeId?: string;
  leaveType?: string;
  startDate: string;
  endDate: string;
  reason: string;
}) {
  try {
    const { data } = await api.submitLeave(payload);
    return data;
  } finally {
    invalidateFunnel("leaves:");
  }
}
