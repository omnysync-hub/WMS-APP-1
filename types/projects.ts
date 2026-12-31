/** Shapes returned by the ERP's /api/mobile/projects and /api/petty-cash (project site work). */
export type ProjectRole = "pm" | "assistant_manager" | "supervisor" | "engineer" | "member";

export type BoqLine = {
  id: string;
  itemCode?: string | null;
  description: string;
  unit?: string | null;
  plannedQty: number;
  completedQty: number;
};

export type TeamPerson = {
  employeeId: string;
  name?: string | null;
  designation?: string | null;
  projectRole?: string | null;
  attendanceToday?: string;
};

export type SiteProject = {
  id: string;
  projectNumber?: string | null;
  name: string;
  stage: string;
  customer?: { name?: string | null } | null;
  siteAddress?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  roleInProject: ProjectRole;
  supervisorName?: string | null;
  managerName?: string | null;
  assistantManagerName?: string | null;
  boqItems: BoqLine[];
  team: TeamPerson[];
  pendingTaskAccepts?: number;
  /** When the supervisor told the office the work is finished. */
  completionReportedAt?: string | null;
  papersNeeded?: { tests?: boolean; snag?: boolean; warranty?: boolean };
};

export type TaskLine = {
  boqItemId: string;
  description: string;
  unit?: string | null;
  qtySlice?: number;
  plannedQty: number;
  completedQty: number;
};

export type SiteTask = {
  id: string;
  title: string;
  description?: string;
  status: string;
  startDate?: string | null;
  dueDate?: string | null;
  overdue?: boolean;
  progressPercent?: number;
  boqLines: TaskLine[];
  assignments: { employeeId: string; name?: string | null; role: string; status: string }[];
  myRole: string;
  needsMyAcceptance: boolean;
  canStart: boolean;
  canComplete: boolean;
};

export type MaterialRow = {
  id: string;
  title: string;
  qty: number;
  unit?: string | null;
  status: string;
  dcNumber?: string | null;
  signedDcUrl?: string | null;
  mirStatus?: string | null;
  mirSignedUrl?: string | null;
  decisionNote?: string | null;
  createdAt: string;
  quantities: {
    qtyRequested: number;
    qtyIssued: number;
    qtyDelivered: number;
    qtyUsed: number;
    qtyReturned: number;
    qtyOnSite: number;
    qtyInTransit: number;
  };
  returnRows?: { id: string; qty: number; status: string }[];
};

export type ProgressRow = {
  id: string;
  date: string;
  workDone: string;
  problems?: string | null;
  boqQuantities?: { boqItemId: string; description: string; unit?: string; qtyDone: number }[] | null;
  photoCount?: number;
  wirStatus?: string;
  postedBy?: string | null;
  createdAt: string;
};

export type CustodyRow = {
  id: string;
  assetName: string;
  assetTag?: string | null;
  issuedToId?: string | null;
  issuedToName?: string | null;
  status: string;
  issuedAt?: string;
};

export type ToolRequest = {
  id: string;
  assetName: string;
  quantity?: number;
  purpose?: string | null;
  status: string;
  requestedById?: string | null;
  decisionNote?: string | null;
  createdAt: string;
};

export type SiteDocument = {
  id: string;
  kind: string;
  title: string;
  hasFile?: boolean;
  status?: string | null;
  subtype?: string | null;
  signedByName?: string | null;
  revisionNo?: number;
  drawingNo?: string | null;
  createdAt: string;
};

export type ClaimDay = {
  id: string;
  mode: string;
  status: string;
  date: string;
  spent: number;
  supervisorId?: string | null;
  entries: { id: string; title: string; amount: number }[];
};

export type PettySlip = {
  id: string;
  slipNumber: string;
  purpose: string;
  status: string;
  requestedAmount: number;
  approvedAmount?: number | null;
  releasedAmount: number;
  spentAmount: number;
  rejectReason?: string | null;
  createdAt: string;
};

export type PettyEntry = {
  id: string;
  title: string;
  amount: number;
  expenseDate: string;
  status: string;
};

export type ProjectDetail = {
  project: SiteProject;
  tasks: SiteTask[];
  materialRequests: MaterialRow[];
  dailyProgress: ProgressRow[];
  assetCustody: CustodyRow[];
  assetRequests: ToolRequest[];
  availableAssets: { id: string; tag?: string; name: string; category?: string }[];
  documents: SiteDocument[];
  latestDrawings: SiteDocument[];
  petty: { days: ClaimDay[] };
};
