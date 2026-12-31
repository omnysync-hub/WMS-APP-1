import axios from "axios";
import { ERP_BASE_URL, apiClient, isNetworkFailure } from "@/services/api";
import type { PettyEntry, PettySlip, ProjectDetail, SiteProject } from "@/types/projects";

/**
 * Project site work. Every rule (who may do what, stage gates, limits)
 * lives in the ERP; this file only sends the request and hands the ERP's
 * own sentence back to the screen.
 *
 * Project writes are deliberately NOT put in the offline queue: a delivery
 * note or petty entry replayed hours later against changed stock/cash would
 * be refused out of sight. With no signal the form stays filled and says so.
 */
export class ProjectActionError extends Error {
  code: string;
  /** Lines the ERP lists as still missing (finishing the work). */
  missing: string[];
  constructor(message: string, code = "", missing: string[] = []) {
    super(message);
    this.name = "ProjectActionError";
    this.code = code;
    this.missing = missing;
  }
}

function toActionError(err: unknown): ProjectActionError {
  if (isNetworkFailure(err)) {
    return new ProjectActionError(
      "No answer from the office system. Check your internet, then look at the list below before sending again. It may already be saved.",
      "NETWORK"
    );
  }
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { code?: unknown; missing?: unknown; excessNeeded?: unknown } | undefined;
    return new ProjectActionError(
      data?.code === "PETTY_OVERSPEND_CAP"
        ? `This is PKR ${Math.round(Number(data.excessNeeded) || 0).toLocaleString("en-US")} more than the cash you have. Ask the assistant manager to approve the extra first, then save again.`
        : err.message,
      typeof data?.code === "string" ? data.code : "",
      Array.isArray(data?.missing) ? data.missing.map(String) : []
    );
  }
  return new ProjectActionError(err instanceof Error ? err.message : "Something went wrong. Try again.");
}

export async function fetchMyProjects(signal?: AbortSignal): Promise<SiteProject[]> {
  const { data } = await apiClient.get("/api/mobile/projects", { timeout: 25_000, signal });
  return Array.isArray(data?.projects) ? data.projects : [];
}

const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export async function fetchProject(projectId: string, signal?: AbortSignal): Promise<ProjectDetail> {
  const { data } = await apiClient.get("/api/mobile/projects", {
    params: { projectId },
    timeout: 25_000,
    signal,
  });
  if (!data?.project) throw new Error("This project could not be opened. Pull down to try again.");
  return {
    project: { ...data.project, boqItems: list(data.project.boqItems), team: list(data.project.team) },
    tasks: list(data.tasks),
    materialRequests: list(data.materialRequests),
    dailyProgress: list(data.dailyProgress),
    assetCustody: list(data.assetCustody),
    assetRequests: list(data.assetRequests),
    availableAssets: list(data.availableAssets),
    documents: list(data.documents),
    latestDrawings: list(data.latestDrawings),
    petty: { days: list(data.petty?.days) },
  };
}

/** One project action, e.g. projectAction(id, "task_accept", { taskId }). */
export async function projectAction<T = Record<string, unknown>>(
  projectId: string,
  action: string,
  fields: Record<string, unknown> = {}
): Promise<T> {
  try {
    const { data } = await apiClient.post(
      "/api/mobile/projects",
      { ...fields, action, projectId },
      { timeout: 60_000 }
    );
    return data as T;
  } catch (err) {
    throw toActionError(err);
  }
}

export async function fetchPettySlips(projectId: string, signal?: AbortSignal): Promise<PettySlip[]> {
  const { data } = await apiClient.get("/api/petty-cash", { params: { projectId }, timeout: 25_000, signal });
  return list<PettySlip>(data?.requests);
}

export async function fetchPettyEntries(requestId: string, signal?: AbortSignal): Promise<PettyEntry[]> {
  const { data } = await apiClient.get("/api/petty-cash", { params: { id: requestId }, timeout: 25_000, signal });
  return list<PettyEntry>(data?.entries);
}

export async function pettyAction(
  requestId: string,
  action: "add_entry" | "void_entry" | "submit_statement" | "cancel",
  fields: Record<string, unknown> = {}
) {
  try {
    const { data } = await apiClient.post(
      "/api/petty-cash",
      { ...fields, action, id: requestId, requestId },
      { timeout: 60_000 }
    );
    return data;
  } catch (err) {
    throw toActionError(err);
  }
}

/** A five-minute link that opens one drawing or paper in the phone's own viewer. */
export async function projectFileUrl(projectId: string, documentId: string): Promise<string> {
  const { url } = await projectAction<{ url: string }>(projectId, "document_link", { documentId });
  return `${apiClient.defaults.baseURL ?? ERP_BASE_URL}${url}`;
}
