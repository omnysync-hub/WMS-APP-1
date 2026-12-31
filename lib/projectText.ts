import type { MaterialRow, ProjectDetail, SiteProject } from "@/types/projects";
import { formatPktDate, pktDateKey, pktServerTodayKey } from "@/lib/pktTime";

/** Every ERP code shown to site staff goes through here, so no screen prints a raw one. */
export type Tone = "Pending" | "Approved" | "Rejected" | "InProgress" | "Paused";
export type Label = { text: string; tone: Tone };

const STAGES: Record<string, Label> = {
  inquiry: { text: "Not started", tone: "Paused" },
  boq: { text: "Not started", tone: "Paused" },
  drawings: { text: "Not started", tone: "Paused" },
  assigned: { text: "Getting ready", tone: "Pending" },
  in_execution: { text: "Work going on", tone: "InProgress" },
  work_completed: { text: "Work finished", tone: "Approved" },
  audit: { text: "Being checked", tone: "Approved" },
  billed: { text: "Finished", tone: "Approved" },
  warranty: { text: "Finished", tone: "Approved" },
  closed: { text: "Finished", tone: "Approved" },
};

export const stageLabel = (stage: string): Label => STAGES[stage] ?? { text: "Open", tone: "Paused" };
export const isWorking = (p: Pick<SiteProject, "stage">) => p.stage === "in_execution";
export const isFinished = (p: Pick<SiteProject, "stage">) =>
  ["work_completed", "audit", "billed", "warranty", "closed"].includes(p.stage);

export const roleLabel = (role: string) =>
  ({
    pm: "You are the project manager",
    assistant_manager: "You are the assistant manager",
    supervisor: "You are the supervisor",
    engineer: "You are the engineer",
  })[role] ?? "You are on the team";

export const taskLabel = (status: string, needsMe: boolean): Label => {
  if (needsMe) return { text: "New: accept it", tone: "Pending" };
  const map: Record<string, Label> = {
    Assigned: { text: "Waiting for others to accept", tone: "Pending" },
    Accepted: { text: "Ready to start", tone: "InProgress" },
    InProgress: { text: "Working", tone: "InProgress" },
    Completed: { text: "Done, manager to check", tone: "Approved" },
    Verified: { text: "Done and checked", tone: "Approved" },
  };
  return map[status] ?? { text: "Open", tone: "Paused" };
};

export function materialLabel(m: MaterialRow): Label {
  const q = m.quantities;
  if (q.qtyInTransit > 0) return { text: "Sent: get delivery note signed", tone: "Pending" };
  if (m.mirStatus === "rejected" && m.status !== "returned") return { text: "Client refused it", tone: "Rejected" };
  const map: Record<string, Label> = {
    pending_am: { text: "Waiting for assistant manager", tone: "Pending" },
    pending_pm: { text: "Waiting for assistant manager", tone: "Pending" },
    am_accepted: { text: "Approved, store will send it", tone: "InProgress" },
    pm_approved: { text: "Approved, store will send it", tone: "InProgress" },
    awaiting_pr: { text: "Store is buying it", tone: "InProgress" },
    partially_issued: { text: "Part of it received", tone: "InProgress" },
    issued: { text: "Sent by store", tone: "Pending" },
    purchased: { text: "Sent by store", tone: "Pending" },
    delivered: { text: "On site", tone: "InProgress" },
    installed: { text: "Installed", tone: "Approved" },
    returned: { text: "Returned to store", tone: "Paused" },
    rejected: { text: "Not approved", tone: "Rejected" },
  };
  return map[m.status] ?? { text: "Open", tone: "Paused" };
}

export const pettyLabel = (status: string): Label =>
  ({
    requested: { text: "Waiting for approval", tone: "Pending" },
    approved: { text: "Approved, collect from accounts", tone: "InProgress" },
    released: { text: "Cash with you", tone: "InProgress" },
    statement_submitted: { text: "Sent for checking", tone: "Pending" },
    statement_approved: { text: "Checked, accounts will close it", tone: "InProgress" },
    partially_cleared: { text: "Accounts still closing it", tone: "Pending" },
    claim_payable: { text: "Accounts will pay you the extra", tone: "InProgress" },
    cleared: { text: "Closed", tone: "Approved" },
    rejected: { text: "Not approved", tone: "Rejected" },
    cancelled: { text: "Cancelled", tone: "Paused" },
  } as Record<string, Label>)[status] ?? { text: "Open", tone: "Paused" };

export const claimLabel = (status: string): Label =>
  ({
    open: { text: "Not sent yet", tone: "Pending" },
    closed: { text: "Not sent yet", tone: "Pending" },
    claim_submitted: { text: "Accounts will pay you", tone: "InProgress" },
    claim_paid: { text: "Paid", tone: "Approved" },
  } as Record<string, Label>)[status] ?? { text: "With the office", tone: "Pending" };

export const custodyLabel = (status: string): Label =>
  ({
    issued: { text: "Did you receive it?", tone: "Pending" },
    acknowledged: { text: "With you", tone: "InProgress" },
    return_requested: { text: "Store will take it back", tone: "Pending" },
    returned: { text: "Returned", tone: "Approved" },
  } as Record<string, Label>)[status] ?? { text: "Open", tone: "Paused" };

export const toolRequestLabel = (status: string): Label =>
  ({
    requested: { text: "Waiting for approval", tone: "Pending" },
    approved: { text: "Approved, store will give it", tone: "InProgress" },
    issued: { text: "Given", tone: "Approved" },
    rejected: { text: "Not approved", tone: "Rejected" },
    cancelled: { text: "Cancelled", tone: "Paused" },
  } as Record<string, Label>)[status] ?? { text: "Open", tone: "Paused" };

export const wirLabel = (status?: string): Label | null =>
  ({
    requested: { text: "Hidden work: waiting for check", tone: "Pending" },
    approved: { text: "Hidden work: checked, OK", tone: "Approved" },
    rejected: { text: "Hidden work: not OK, fix it", tone: "Rejected" },
  } as Record<string, Label>)[status ?? ""] ?? null;

export const qty = (n: number, unit?: string | null) =>
  `${(Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString("en-US")}${unit ? ` ${unit}` : ""}`;
export const money = (n: number) => `PKR ${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
export const lineLeft = (l: { plannedQty: number; completedQty: number }) =>
  Math.max(0, Math.round((l.plannedQty - l.completedQty) * 1000) / 1000);

export function dayText(value?: string | null): string {
  if (!value) return "";
  return pktDateKey(value) === pktServerTodayKey() ? "Today" : formatPktDate(value);
}

export function percentDone(p: SiteProject): number {
  // Average of the lines: adding metres to pieces would mean nothing.
  const lines = p.boqItems.filter((l) => l.plannedQty > 0);
  if (!lines.length) return 0;
  const done = lines.reduce((s, l) => s + Math.min(1, l.completedQty / l.plannedQty), 0) / lines.length;
  return done >= 1 ? 100 : Math.min(99, Math.round(done * 100));
}

/** Numbers only, at most `decimals` places. Null when it is not a usable amount. */
export function readNumber(text: string, decimals = 3): number | null {
  const t = text.replace(/,/g, "").trim();
  if (!new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`).test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
}

export type NextStep = { title: string; detail: string; button?: string; screen?: string };

/** The ONE thing to do now. Same order the client's flow document puts the steps in. */
export function nextStep(d: ProjectDetail, myId?: string): NextStep {
  const p = d.project;
  const supervisor = p.roleInProject === "supervisor";
  const toAccept = d.tasks.filter((t) => t.needsMyAcceptance);
  if (toAccept.length) {
    return {
      title: toAccept.length === 1 ? "Accept your new task" : `Accept your ${toAccept.length} new tasks`,
      detail: toAccept[0].title,
      button: "See the task",
      screen: "tasks",
    };
  }
  const tool = d.assetCustody.find((c) => c.issuedToId === myId && c.status === "issued");
  if (tool) {
    return { title: "Did you receive this tool?", detail: tool.assetName, button: "Confirm it", screen: "tools" };
  }
  if (isFinished(p)) return { title: "The work is finished", detail: "Nothing more to do on site." };
  if (!isWorking(p)) {
    return {
      title: "Work has not started yet",
      detail: "The office is preparing the budget and the team. You will see your work here.",
    };
  }
  if (supervisor) {
    const refused = d.materialRequests.find((m) => m.mirStatus === "rejected" && m.quantities.qtyOnSite + m.quantities.qtyUsed > 0 && m.status !== "installed");
    if (refused) {
      return { title: "Client refused a material", detail: refused.title, button: "See what to do", screen: "material" };
    }
    const sent = d.materialRequests.find((m) => m.quantities.qtyInTransit > 0);
    if (sent) {
      return {
        title: "Get the delivery note signed",
        detail: `${sent.title}, ${qty(sent.quantities.qtyInTransit, sent.unit)}`,
        button: "Add signed note",
        screen: "material",
      };
    }
    const ready = d.tasks.find((t) => t.canStart);
    if (ready) return { title: "Start your task", detail: ready.title, button: "Open task", screen: "tasks" };
    if (percentDone(p) === 100) {
      return { title: "All work is done", detail: "Tell the office so they can close it.", button: "Finish the work", screen: "finish" };
    }
  }
  if (p.roleInProject === "supervisor" || p.roleInProject === "member") {
    const today = pktServerTodayKey();
    if (!d.dailyProgress.some((r) => pktDateKey(r.date) === today)) {
      return {
        title: "Send today's work",
        detail: "Write what was done and add photos.",
        button: "Write today's work",
        screen: "progress",
      };
    }
  }
  return { title: "You are up to date", detail: "Nothing is waiting for you right now." };
}
