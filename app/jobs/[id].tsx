import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Linking,
  ScrollView,
  Text,
  View,
} from "react-native";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Location from "expo-location";
import { fixWireFields, getPinpointFix } from "@/services/pinpointLocation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Banknote,
  Check,
  Package,
  Wrench,
} from "lucide-react-native";
import { InventoryList, ServicesList } from "@/components/job/JobItemList";
import { CallStorekeeperButton } from "@/components/job/CallStorekeeperButton";
import { JobOverviewCard } from "@/components/job/JobOverviewCard";
import { JobInventorySections } from "@/components/job/JobInventorySections";
import { calculateJobBilling, formatMoney, isTechnicianDoneStatus, parseJobLine, technicianJobStatus } from "@/lib/jobLineFormat";
import { noCollectionCopy, technicianCollects } from "@/lib/jobCollection";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { JobActionToolbar } from "@/components/job/JobActionToolbar";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Card } from "@/components/ui/Card";
import { fetchJob, transitionJob, saveJobInventoryUsage, isQueuedOfflineResult, newIdempotencyKey } from "@/services/jobsService";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import {
  markJobAsAccepted,
  markJobAcceptQueued,
  rollbackJobAccept,
  silenceRingForAcceptAttempt,
} from "@/services/jobAssignmentAlert";
import { useAuthStore } from "@/store/authStore";
import { colors, layout, icon, radius, space, type } from "@/constants/theme";
import { toast } from "@/store/toastStore";
import { haptic } from "@/lib/haptics";
import type { JobItem } from "@/types";

function JobDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const employee = useAuthStore((s) => s.employee);
  const [items, setItems] = useState<JobItem[]>([]);

  const query = useQuery({
    queryKey: ["job", id],
    enabled: !!id,
    // Hardening B18: forward React Query's AbortSignal — leaving the
    // screen cancels the in-flight detail fetch instead of paying for a
    // download nobody will see on a slow link.
    queryFn: ({ signal }) => fetchJob(id!, signal),
  });

  // Audit F3: local items used to be overwritten from query.data on EVERY
  // data change — any background refetch (e.g. a late response racing the
  // post-save invalidation) reset quantities the technician was mid-edit
  // on. Now the local copy only re-syncs when the job changes or the
  // server's item-id set changes, and rows the technician has edited
  // (dirty ids) keep their local values across a re-sync.
  const dirtyItemIdsRef = useRef<Set<string>>(new Set());
  const itemSyncRef = useRef<{ jobId: string | null; idsKey: string }>({
    jobId: null,
    idsKey: "",
  });

  useEffect(() => {
    const serverItems = query.data?.items;
    if (serverItems) {
      const idsKey = serverItems.map((it) => it.id).join(",");
      const jobChanged = itemSyncRef.current.jobId !== id;
      const setChanged = itemSyncRef.current.idsKey !== idsKey;
      if (jobChanged || setChanged) {
        if (jobChanged) dirtyItemIdsRef.current.clear();
        const dirty = dirtyItemIdsRef.current;
        setItems((prev) =>
          serverItems.map((srv) => {
            if (!dirty.has(srv.id)) return srv;
            return prev.find((p) => p.id === srv.id) ?? srv;
          })
        );
        itemSyncRef.current = { jobId: id ?? null, idsKey };
      }
    }
    if (
      query.data?.status &&
      query.data.status !== "Assigned" &&
      query.data.status !== "Cancelled" &&
      query.data.status !== "TechnicianReassigned"
    ) {
      // Live server status past Assigned = confirmed; record it truthfully.
      void markJobAsAccepted(id, undefined, undefined, {
        observedStatus: query.data.status,
      }).catch(() => {});
    }
  }, [query.data, id]);

  // Hardening C7: transitions carried NO idempotency key — a retry after
  // a lost response could double-apply. One key per action per screen
  // session, reused across retries of that action, cleared on a
  // confirmed (non-queued) success.
  const transitionKeysRef = useRef<Map<string, string>>(new Map());
  const keyForAction = (action: string) => {
    let key = transitionKeysRef.current.get(action);
    if (!key) {
      key = newIdempotencyKey(`job-${action}`);
      transitionKeysRef.current.set(action, key);
    }
    return key;
  };

  const mutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const action = String(payload.action ?? "");
      if (action !== "accept") {
        return transitionJob(id!, payload, keyForAction(action));
      }
      // Accept: mute the ring during the attempt only. Mark confirmed
      // after the ERP answers, queued if it went to the offline queue,
      // and roll back (un-mark + re-ring if still assigned) on a
      // definitive failure — never mark before confirmation.
      const snapshot = await silenceRingForAcceptAttempt();
      try {
        const result = await transitionJob(id!, payload, keyForAction(action));
        if (isQueuedOfflineResult(result)) {
          await markJobAcceptQueued(id);
        } else {
          await markJobAsAccepted(id, undefined, employee?.id);
        }
        return result;
      } catch (err) {
        await rollbackJobAccept(id, undefined, employee?.id, snapshot);
        throw err;
      }
    },
    onSuccess: async (data, vars) => {
      qc.invalidateQueries({ queryKey: ["job", id] });
      qc.invalidateQueries({ queryKey: ["jobs"] });
      qc.invalidateQueries({ queryKey: ["requests"] });
      const action = String(vars.action ?? "");
      // Hardening C6: a queued transition is not done — the old code
      // toasted "Job accepted" / "Started on site" even when the action
      // had only been written to the offline queue.
      if (isQueuedOfflineResult(data)) {
        toast("Queued on this phone — not sent yet. It'll send when you're back online.", "error");
        return;
      }
      transitionKeysRef.current.delete(action);
      if (action === "accept") {
        // Marking already happened in mutationFn on confirmation.
        toast("Job accepted", "success");
      }
      else if (action === "start") toast("Started on site", "success");
      else if (action === "resume") toast("Work resumed", "success");
    },
    onError: (e: Error) => {
      void haptic.error();
      Alert.alert("Couldn't do that", e.message);
    },
  });

  async function withGps(action: string) {
    const { status } = await Location.requestForegroundPermissionsAsync();
    let lat: number | undefined;
    let lng: number | undefined;
    let accuracy: number | null | undefined;
    let mocked: boolean | undefined;
    let gpsTimestamp: string | undefined;
    if (status === "granted") {
      // Job actions (arrive/start/complete) are location proof — capture a
      // pinpoint fix (waits briefly for ≤30 m accuracy) and send its TRUE
      // accuracy radius + mocked flag with the coordinates.
      const loc = await getPinpointFix().catch(() => null);
      if (loc) {
        lat = loc.coords.latitude;
        lng = loc.coords.longitude;
        const wire = fixWireFields(loc);
        accuracy = wire.accuracy;
        mocked = wire.mocked;
        gpsTimestamp = new Date(loc.timestamp || Date.now()).toISOString();
      }
    }
    // Audit F5: the mutation's onError already alerts — swallow the
    // rejection here so the `void withGps(...)` call sites don't ALSO
    // surface it as an unhandled promise rejection.
    await mutation
      .mutateAsync({
        action,
        lat,
        lng,
        accuracy,
        mocked,
        gpsTimestamp,
        actor: employee?.name ?? "Technician",
      })
      .catch(() => {});
  }

  const [savingInventory, setSavingInventory] = useState(false);

  const handleSaveInventory = async () => {
    if (!id) return;
    // Quantity is mandatory for every material line being saved: it must be
    // recorded and greater than zero (decimals allowed). A part that was not
    // used at all is marked unused at Finish Job (leftover return), not by
    // saving a zero/blank usage here.
    const materialItems = items.filter((it) => it.id && !parseJobLine(it).isService);
    for (const it of materialItems) {
      const qty = it.quantityActual;
      if (qty == null || !Number.isFinite(Number(qty)) || Number(qty) <= 0) {
        void haptic.error();
        Alert.alert(
          "Quantity required",
          `Enter the used quantity for “${parseJobLine(it).title}” — quantity is required and must be greater than 0. If a part wasn't used at all, leave it for Finish Job, where it is recorded as leftover/returned.`
        );
        return;
      }
    }
    if (materialItems.length === 0) {
      Alert.alert("Nothing to save", "There are no parts or materials on this job yet.");
      return;
    }
    setSavingInventory(true);
    void haptic.tap();
    try {
      // ERP reads `quantityActual` — sending `actualQty` silently saved 0
      // for every line and wiped the usage the technician had recorded.
      const inventoryPayload = materialItems.map((it) => ({
        id: it.id,
        quantityActual: Number(it.quantityActual),
      }));
      const result = await saveJobInventoryUsage(
        id,
        inventoryPayload,
        employee?.name ?? "Technician"
      );
      if (isQueuedOfflineResult(result)) {
        void haptic.warn();
        toast("Offline — inventory usage queued, not saved yet. It will send when you reconnect.", "error");
        return;
      }
      void haptic.success();
      toast("Inventory usage saved", "success");
      await qc.invalidateQueries({ queryKey: ["job", id] });
      await qc.invalidateQueries({ queryKey: ["jobs"] });
    } catch (e: any) {
      void haptic.error();
      Alert.alert("Save Failed", e?.message || "Could not save inventory usage.");
    } finally {
      setSavingInventory(false);
    }
  };

  const job = query.data;

  if (query.isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, padding: layout.screen, paddingTop: layout.screenTop }}>
        <LoadingCards label="Loading job details…" count={3} />
      </View>
    );
  }

  if (!job) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, padding: layout.screen, paddingTop: layout.screenTop }}>
        {query.isError ? (
          <>
            <InlineBanner title="Couldn't load this job" detail="Check your connection, then try again." tone="error" />
            <Button title="Try again" onPress={() => void query.refetch()} />
          </>
        ) : (
          <EmptyState title="Job not found" message="It may have been reassigned or removed. Go back to your jobs list and pull down to refresh." />
        )}
      </View>
    );
  }

  const isReassigned = job.status === "TechnicianReassigned";
  const successor = (job.childJobs && job.childJobs[0]) || null;
  const statusView = technicianJobStatus(String(job.status));
  const showTeam = (job.assignments?.length || 0) > 1 && !isReassigned;
  const billing = calculateJobBilling(job, items);
  const collects = technicianCollects(job);
  const discountRequests = job.discountRequests ?? [];
  const pendingDiscount = discountRequests.find((r) => r.status === "pending");
  const lastDecided = discountRequests.find((r) => r.status !== "pending");
  const rateChangeRequests = job.rateChangeRequests ?? [];
  const pendingRateChange = rateChangeRequests.find((r) => r.status === "pending");
  const lastDecidedRateChange = rateChangeRequests.find(
    (r) => r.status === "approved" || r.status === "rejected"
  );
  const feedbackGatePending =
    !!job.feedbackGate &&
    !job.feedbackGate.satisfied &&
    ["AwaitingFeedback", "CompletedPendingVerification"].includes(String(job.status));
  // Parts & materials usage opens once the job has started (the technician
  // records usage while working — see the Parts card below).
  const jobStarted = ["InProgress", "Paused"].includes(String(job.status));
  // B5 (client, 2026-12-01): the "Store & discounts" section and discount
  // actions must NOT show before/during the job — they appear only at the
  // finish/end stage. (The Nov-27 fix showed them from "job started", which
  // is not what the client asked for.) Discount requests are additionally
  // hosted inside the Finish Job flow (complete-modal) while finishing.
  const jobEnded = isTechnicianDoneStatus(String(job.status));
  // Client feedback 2026-12-02: NO discount entry on the job detail screen
  // once the job is finished. The Dec-01 batch kept an "Ask for discount"
  // entry in the post-finish states (AwaitingFeedback /
  // CompletedPendingVerification); the client objected — discount requests
  // are made only while finishing, inside the Finish Job flow
  // (complete-modal). The ERP endpoint still accepts office-side requests
  // in those states (JobsService.requestJobDiscount); only this technician
  // entry is gone. Request status stays visible via the banners below.

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ paddingHorizontal: layout.screen, paddingTop: space.md, paddingBottom: space.sm }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md, flexWrap: "wrap" }}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text maxFontSizeMultiplier={1.3} style={{ color: colors.text, fontSize: 22, lineHeight: 28, fontWeight: "900" }}>
              {job.jobNumber}
            </Text>
            {statusView.label === "Done" ? (
              <Text style={{ color: colors.textMuted, marginTop: 4, fontSize: 14 }}>
                Finished on your side
              </Text>
            ) : null}
          </View>
          {statusView.showBadge ? (
            <StatusBadge label={statusView.label} friendly />
          ) : statusView.label === "Done" ? (
            <Text style={{ color: colors.success, fontWeight: "800", fontSize: 14 }}>Done</Text>
          ) : null}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: layout.screen, paddingBottom: 190 }}>
        {isReassigned ? (
          <Card style={{ marginBottom: layout.stack, gap: space.sm, backgroundColor: colors.surfaceElevated }}>
            <Text style={{ color: colors.text, fontWeight: "800", fontSize: 15 }}>
              This job was reassigned
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 18 }}>
              Continue on the successor work order
              {successor ? ` ${successor.jobNumber}` : ""}.
            </Text>
            {successor ? (
              <PressableScale
                onPress={() =>
                  router.push({ pathname: "/jobs/[id]", params: { id: successor.id } })
                }
              >
                <Text style={{ color: colors.focus, fontWeight: "800", fontSize: 15, lineHeight: 48 }}>
                  Open {successor.jobNumber}
                </Text>
              </PressableScale>
            ) : null}
          </Card>
        ) : null}

        {showTeam ? (
          <Card style={{ marginBottom: layout.stack, gap: space.sm }}>
            <Text
              style={{
                color: colors.textDim,
                fontSize: 12.5, lineHeight: 17,
                fontWeight: "800",
                letterSpacing: 0.6,
              }}
            >
              ASSIGNED TECHNICIANS
            </Text>
            {job.assignments!.map((a) => (
              <Text key={a.id} style={{ color: colors.text, fontSize: 14 }}>
                {(a.technician && a.technician.name) || a.technicianId}
                {a.role === "primary" ? " · lead" : " · assistant"}
                {a.status ? ` · ${a.status}` : ""}
              </Text>
            ))}
          </Card>
        ) : null}

        <JobOverviewCard job={job} />

        {feedbackGatePending ? (
          <View style={{ marginTop: layout.stack }}>
            <InlineBanner
              title="Waiting for customer feedback — the office records the customer's feedback call before final billing."
              tone="info"
            />
          </View>
        ) : null}


        {/* Services & Equipment Section */}
        <Card style={{ marginTop: layout.section, gap: space.md }}>
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: radius.sm,
                  flexShrink: 0,
                  backgroundColor: "#2563EB20",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Wrench size={icon.control} strokeWidth={icon.stroke} color={colors.secondary} />
              </View>
              <Text
                style={{
                  color: colors.text,
                  fontWeight: "900",
                  fontSize: 16,
                  letterSpacing: 0.8,
                }}
              >
                SERVICES
              </Text>
            </View>
            <Text style={{ color: colors.textDim, fontSize: 13, lineHeight: 18 }}>
              Billable services, tasks, and labor on this job.
            </Text>
          </View>

          <ServicesList
            items={items}
            editable={job.status === "InProgress"}
            onChangeRate={(itemId, rate) => {
              dirtyItemIdsRef.current.add(itemId);
              setItems((prev) =>
                prev.map((it) =>
                  it.id === itemId ? { ...it, unitRate: rate, unitPrice: rate } : it
                )
              );
            }}
            onChangeActual={(itemId, qty) => {
              dirtyItemIdsRef.current.add(itemId);
              setItems((prev) =>
                prev.map((it) =>
                  it.id === itemId ? { ...it, quantityActual: qty, quantityPlanned: qty } : it
                )
              );
            }}

          />

          {job.status === "InProgress" && (
            <Button
              title="Add service"
              size="md"
              variant="secondary"
              icon={<Wrench size={icon.control} strokeWidth={icon.stroke} color={colors.onSecondaryContainer} />}
              onPress={() =>
                router.push({
                  pathname: "/jobs/add-services",
                  params: { jobId: id, jobNumber: job.jobNumber },
                })
              }
              style={{ marginTop: 4 }}
            />
          )}
        </Card>

        {/* Inventory Section — hidden until the job has started */}
        {jobStarted && (
        <Card style={{ marginTop: layout.section, gap: space.md }}>
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: radius.sm,
                  flexShrink: 0,
                  backgroundColor: colors.primaryMuted,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Package size={icon.control} strokeWidth={icon.stroke} color={colors.focus} />
              </View>
              <Text
                style={{
                  color: colors.text,
                  fontWeight: "900",
                  fontSize: 16,
                  letterSpacing: 0.8,
                }}
              >
                PARTS & MATERIALS
              </Text>
            </View>
            <Text style={{ color: colors.textDim, fontSize: 13, lineHeight: 18 }}>
              Stock items and materials. Set how much you used and track line prices.
            </Text>
          </View>

          <InventoryList
            items={items}
            editable={job.status === "InProgress" || job.status === "Accepted"}
            onChangeActual={(itemId, qty) => {
              dirtyItemIdsRef.current.add(itemId);
              setItems((prev) =>
                prev.map((it) => (it.id === itemId ? { ...it, quantityActual: qty } : it))
              );
            }}
          />

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.sm }}>
            {(job.status === "InProgress" || job.status === "Accepted") && (
              <View style={{ flexGrow: 1, flexBasis: 150 }}>
                <Button
                  title="Save inventory"
                  size="md"
                  loading={savingInventory}
                  icon={<Check size={icon.control} strokeWidth={2.6} color="#fff" />}
                  onPress={handleSaveInventory}
                  style={{
                    backgroundColor: colors.success,
                  }}
                />
              </View>
            )}
            {(job.status === "InProgress" || job.status === "Paused") && (
              <View style={{ flexGrow: 1, flexBasis: 150 }}>
                <Button
                  title="Request inventory"
                  size="md"
                  icon={<Package size={icon.control} strokeWidth={icon.stroke} color="#fff" />}
                  onPress={() =>
                    router.push({
                      pathname: "/jobs/inventory-request",
                      params: { jobId: id, jobNumber: job.jobNumber },
                    })
                  }
                  style={{
                    backgroundColor: colors.surfaceElevated,
                    borderWidth: 1.5,
                    borderColor: colors.border,
                  }}
                />
              </View>
            )}
          </View>

          <CallStorekeeperButton />
        </Card>
        )}

        {/* Job Billing & Total Summary Card */}
        <Card style={{ marginTop: layout.section, gap: space.md }}>
          {/* Header: Title + Big Net Amount */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: radius.md,
                flexShrink: 0,
                backgroundColor: "rgba(16, 185, 129, 0.15)",
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 1,
                borderColor: "rgba(16, 185, 129, 0.3)",
              }}
            >
              <Banknote size={icon.row} strokeWidth={icon.stroke} color={colors.success} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={{
                  color: colors.textDim,
                  fontWeight: "800",
                  fontSize: 12.5, lineHeight: 17,
                  letterSpacing: 0.8,
                  textTransform: "uppercase",
                }}
              >
                Job Billing & Total
              </Text>
              <Text style={{ color: colors.text, fontWeight: "900", fontSize: 24, lineHeight: 30, marginTop: 2, fontVariant: ["tabular-nums"] }}>
                {formatMoney(billing.netTotal)}
              </Text>
            </View>
          </View>

          <View
            style={{
              backgroundColor: colors.surface,
              borderRadius: radius.md,
              padding: space.md,
              gap: space.sm,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
              <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20, flex: 1 }}>Services & Labor</Text>
              <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "700", fontSize: 14, lineHeight: 20, textAlign: "right", fontVariant: ["tabular-nums"] }}>
                {formatMoney(billing.servicesTotal)}
              </Text>
            </View>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
              <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20, flex: 1 }}>Parts & Materials</Text>
              <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "700", fontSize: 14, lineHeight: 20, textAlign: "right", fontVariant: ["tabular-nums"] }}>
                {formatMoney(billing.materialsTotal)}
              </Text>
            </View>
            {billing.totalDiscount > 0 ? (
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md }}>
                <Text style={{ color: colors.warning, fontSize: 14, fontWeight: "700" }}>Approved Discount</Text>
                <Text style={{ color: colors.warning, fontWeight: "800", fontSize: 14 }}>
                  - {formatMoney(billing.totalDiscount)}
                </Text>
              </View>
            ) : null}
            {billing.taxAmount > 0 ? (
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md }}>
                <Text style={{ color: colors.textMuted, fontSize: 14, fontWeight: "700" }}>{billing.taxLabel}</Text>
                <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14 }}>
                  {billing.taxInclusive ? "" : "+ "}{formatMoney(billing.taxAmount)}
                </Text>
              </View>
            ) : null}
            <View style={{ height: 1, backgroundColor: colors.divider, marginVertical: space.xs }} />
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md }}>
              <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14 }}>
                {collects ? "Total to Collect" : "You collect"}
              </Text>
              <Text style={{ color: colors.text, fontWeight: "900", fontSize: 16 }}>
                {formatMoney(collects ? billing.netTotal : 0)}
              </Text>
            </View>
          </View>

          {!collects ? (
            <InlineBanner title={noCollectionCopy(job).title} detail={noCollectionCopy(job).detail} tone="info" />
          ) : null}

          {/* Discount request status */}
          {pendingDiscount ? (
            <InlineBanner
              title="Discount request pending"
              detail={`${pendingDiscount.discountType === "percent" ? `${pendingDiscount.discountValue}%` : formatMoney(pendingDiscount.discountValue)} (${formatMoney(pendingDiscount.requestedAmount)}) — waiting for office approval.`}
              tone="warn"
            />
          ) : lastDecided ? (
            <InlineBanner
              title={lastDecided.status === "approved" ? "Discount approved" : "Discount declined"}
              detail={
                lastDecided.status === "approved"
                  ? `${formatMoney(lastDecided.approvedAmount ?? lastDecided.requestedAmount)} off. Amount due now ${formatMoney(job.billingSummary?.customerPays ?? billing.netTotal)}.`
                  : lastDecided.decisionNote || "Office kept the normal price."
              }
              tone={lastDecided.status === "approved" ? "info" : "warn"}
            />
          ) : null}
          {/* Rate-change request status (proposals are made from Finish Job) */}
          {pendingRateChange ? (
            <InlineBanner
              title={`Rate change requested for ${pendingRateChange.itemDescription ?? "a service"}: ${formatMoney(pendingRateChange.currentRate)} → ${formatMoney(pendingRateChange.proposedRate)} — waiting for office approval.`}
              tone="warn"
            />
          ) : lastDecidedRateChange ? (
            <InlineBanner
              title={
                lastDecidedRateChange.status === "approved"
                  ? `Rate updated: ${lastDecidedRateChange.itemDescription ?? "Service"} is now ${formatMoney(lastDecidedRateChange.proposedRate)} (approved by ${lastDecidedRateChange.decidedBy ?? "the office"}).`
                  : `Rate change declined for ${lastDecidedRateChange.itemDescription ?? "a service"} — office kept ${formatMoney(lastDecidedRateChange.currentRate)}.`
              }
              tone={lastDecidedRateChange.status === "approved" ? "info" : "warn"}
            />
          ) : null}
        </Card>

        {jobEnded && (
          <View style={{ marginTop: layout.section }}>
            <JobInventorySections job={job} items={items} />
          </View>
        )}
      </ScrollView>

      {!isReassigned && (
        <JobActionToolbar
          status={job.status}
          loading={mutation.isPending}
          onAccept={() =>
            mutation.mutate({
              action: "accept",
              actor: employee?.name ?? "Technician",
              technicianId: employee?.id,
            })
          }
          onStart={() => void withGps("start")}
          onResume={() => void withGps("resume")}
          onPause={() =>
            router.push({
              pathname: "/jobs/pause-modal",
              params: { jobId: id },
            })
          }
          onComplete={() =>
            router.push({
              pathname: "/jobs/complete-modal",
              params: {
                jobId: id,
                itemsJson: JSON.stringify(items),
              },
            })
          }
        />
      )}
    </View>
  );
}

export default withErrorBoundary(JobDetailScreen, "the job details");
