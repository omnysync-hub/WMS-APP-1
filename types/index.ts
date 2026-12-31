export type EmployeeRole =
  | "technician"
  | "dispatcher"
  | "accountant"
  | "admin"
  | "storekeeper"
  | "call_center"
  | "hr"
  | "office_staff"
  | string;

export type Employee = {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  role: EmployeeRole;
  department?: string | null;
  designation?: string | null;
  employmentType?: string | null;
  faceEnrolled?: boolean;
  status?: string | null;
  joinDate?: string | null;
  reportingManagerId?: string | null;
  reportingManager?: {
    id: string;
    name: string;
    phone?: string | null;
    designation?: string | null;
  } | null;
};

export type JobStatus =
  | "Assigned"
  | "Accepted"
  | "InProgress"
  | "Paused"
  | "AwaitingFeedback"
  | "CompletedPendingVerification"
  | "Finalized"
  | "Verified"
  | "Completed"
  | "Cancelled"
  | "TechnicianReassigned"
  | string;

export type JobItem = {
  id: string;
  name?: string;
  description?: string;
  quantityPlanned?: number;
  quantityActual?: number | null;
  unitPrice?: number;
  unitRate?: number;
  isService?: boolean;
  type?: string;
  itemType?: string;
  category?: string;
  sku?: string;
  unit?: string;
};

export type JobRateChangeRequest = {
  id: string;
  jobItemId: string;
  itemDescription?: string;
  currentRate: number;
  proposedRate: number;
  note?: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled" | string;
  requestedByName?: string;
  decidedBy?: string | null;
  decisionNote?: string | null;
  createdAt: string;
};

/** Server-computed customer-feedback gate returned by GET /api/jobs/:id */
export type JobFeedbackGate = {
  satisfied: boolean;
  via: "feedback" | "override" | null;
  override: { by?: string | null; at?: string | null; reason?: string | null } | null;
};

export type JobDiscountRequest = {
  id: string;
  jobId: string;
  itemId?: string | null;
  discountType: "percent" | "amount" | string;
  discountValue: number;
  requestedAmount: number;
  approvedAmount?: number | null;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled" | string;
  requestedByName?: string;
  decidedBy?: string | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
  createdAt: string;
};

/** Server-computed billing summary returned by GET /api/jobs/:id */
export type JobBillingSummary = {
  gross: number;
  discount: number;
  net: number;
  customerPays: number;
  isFoc: boolean;
  referringCompany?: string | null;
  focAmountReceived?: number;
  focPaymentStatus?: "awaiting_company_payment" | "received" | null;
  paymentCollectionMode?: string;
  technicianCollects: boolean;
  technicianExpectedCollection: number;
  pendingDiscountRequests?: number;
  /** Sales tax applied to this job's invoice (null/absent = no tax). Set in ERP Settings > Taxes. */
  tax?: JobTaxInfo | null;
  /** Amount the customer pays including tax. */
  totalWithTax?: number;
};

/** One part of a split tax (services vs goods at different rates), as
 * returned by the ERP's TaxSettingsService.describe(). */
export type JobTaxComponent = {
  part: "services" | "goods";
  code?: string | null;
  name?: string | null;
  ratePercent: number;
  base: number;
  tax: number;
};

export type JobTaxInfo = {
  enabled: boolean;
  code?: string | null;
  name?: string | null;
  ratePercent: number;
  inclusive: boolean;
  applyAfterDiscount: boolean;
  rounding?: { mode?: "nearest" | "up" | "down"; decimals?: number };
  taxAmount: number;
  total: number;
  /** Present when services and goods are taxed at DIFFERENT rates (e.g.
   * PRA 16% on labour + GST 18% on parts). The single ratePercent above is
   * then only an effective/display rate — recomputing with it alone
   * mis-taxes the job. calculateJobBilling uses these components. */
  components?: JobTaxComponent[] | null;
};

export type JobAssignment = {
  id: string;
  jobId?: string;
  technicianId: string;
  role?: "primary" | "assistant" | string;
  status?: string;
  technician?: { id: string; name?: string; phone?: string | null };
};

export type Job = {
  id: string;
  jobNumber: string;
  status: JobStatus;
  priority?: string;
  jobType?: string | null;
  manualJobNumber?: string | null;
  createdAt?: string | null;
  customerName?: string;
  customerPhone?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  notes?: string | null;
  remarks?: string | null;
  discountAmount?: number | null;
  discountReason?: string | null;
  /** FOC = referred by an external company: customer pays nothing, the company pays the office later */
  isFoc?: boolean;
  focReason?: string | null;
  /** "technician" (collect on site) | "office" (office/accounts collects; technician collects nothing) */
  paymentCollectionMode?: "technician" | "office" | string;
  discountRequests?: JobDiscountRequest[];
  rateChangeRequests?: JobRateChangeRequest[];
  feedbackGate?: JobFeedbackGate | null;
  feedbackOverrideBy?: string | null;
  feedbackOverrideAt?: string | null;
  feedbackOverrideReason?: string | null;
  billingSummary?: JobBillingSummary;
  items?: JobItem[];
  assignedTechnicianId?: string | null;
  parentJobId?: string | null;
  reassignedFromJobId?: string | null;
  parentJob?: { id: string; jobNumber: string; status?: string } | null;
  childJobs?: { id: string; jobNumber: string; status?: string }[];
  assignments?: JobAssignment[];
  inventoryRequests?: {
    id?: string;
    item?: string;
    qtyRequested?: number;
    qtyIssued?: number;
    unit?: string;
    status?: string;
  }[];
  expenseClaims?: {
    id: string;
    amount: number;
    note?: string | null;
    category?: string | null;
    allocationGroupId?: string | null;
    /** Hosted receipt URL or inline data:image photo attached to the expense. */
    receiptUrl?: string | null;
    /** Full receipt photo set (ERP stores receiptUrls[] on the claim and the
     *  lite jobs list returns expenseClaims in full). receiptUrl is only the
     *  first photo — history must read this array to show every receipt. */
    receiptUrls?: string[] | null;
    /** Auto-expense provenance: "auto_food" | "auto_petrol"; null/absent for manual claims. */
    source?: string | null;
    status?: string | null;
    createdAt?: string | null;
  }[];
  careOfParty?: {
    companyName?: string;
    personName?: string;
    phone?: string | null;
  } | null;
  customer?: {
    name?: string;
    phone?: string;
    email?: string | null;
    address?: string;
    addressText?: string;
    lat?: number | null;
    lng?: number | null;
  };
};

export type DispatchRequest = {
  id: string;
  recipientId: string;
  senderName?: string;
  senderRole?: string;
  type: string;
  title: string;
  body: string;
  priority: "urgent" | "high" | "normal" | "low" | string;
  payloadJson?: string | null;
  actionRequired: boolean;
  actionStatus: "pending" | "accepted" | "rejected" | "acknowledged" | string;
  deliveryStatus?: string;
  createdAt: string;
};

export type LeaveBalance = {
  leaveTypeId: string;
  name: string;
  allocated: number;
  used: number;
  remaining: number;
};

export type LeaveRequest = {
  id: string;
  leaveTypeId?: string;
  leaveType?: { name: string } | string;
  startDate: string;
  endDate: string;
  daysCount?: number;
  reason?: string;
  status: "Pending" | "Approved" | "Rejected" | string;
  approvedBy?: string | null;
  createdAt: string;
};

export type GeofenceZone = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  isActive: boolean;
  createdAt?: string;
};

export type AttendanceSubmitPayload = {
  /** Project site this check-in is for; check-out follows the check-in. */
  projectId?: string;
  employeeId: string;
  geofenceZoneId?: string;
  lat: number;
  lng: number;
  /** True accuracy radius (m) of the punch fix; null when unreported. */
  accuracy?: number | null;
  /** OS mock-location flag for the punch fix. */
  mocked?: boolean;
  timestamp: string;
  faceMatchScore: number;
  livenessScore?: number;
  deviceId: string;
  notes?: string;
  /** Sent only for an online backup check after face matching is exhausted. */
  backupPassword?: string;
  /** Punch action: CHECK_IN marks technician Available & Ready; CHECK_OUT clocks out at end of day */
  punchType?: "CHECK_IN" | "CHECK_OUT";
};

export type AttendanceSubmitResult = {
  status: "accepted" | "accepted-but-flagged" | "rejected";
  code: string;
  message: string;
  log?: AttendanceLog;
  withinGeofence?: boolean;
  distanceMeters?: number;
  flaggedForReview?: boolean;
  flagReason?: string | null;
  calculatedSpeedKmH?: number | null;
  zoneName?: string;
  queued?: boolean;
};

export type AttendanceLog = {
  id: string;
  employeeId: string;
  type?: "check_in" | "check_out" | string;
  timestamp: string;
  lat?: number;
  lng?: number;
  faceMatchScore?: number;
  withinGeofence?: boolean;
  flaggedForReview?: boolean;
  flagReason?: string | null;
  result?: string;
  notes?: string | null;
  deviceId?: string | null;
  geofenceZoneId?: string | null;
  geofenceZone?: { id: string; name: string } | null;
};
