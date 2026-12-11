import { useCallback, useMemo, useRef, useState } from "react";
import {
  FlatList,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SyncStatusBanner } from "@/components/ui/SyncStatusBanner";
import { Chip } from "@/components/ui/Chip";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { Redirect, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react-native";
import { JobCard } from "@/components/job/JobCard";
import { EmptyState } from "@/components/ui/EmptyState";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { batchAcceptJobs, fetchJobs, isQueuedOfflineResult, newIdempotencyKey, transitionJob } from "@/services/jobsService";
import { isTechnicianDoneStatus } from "@/lib/jobLineFormat";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchRequests } from "@/services/requestsService";
import { useAuthStore } from "@/store/authStore";
import { useSyncStore } from "@/store/syncStore";
import { formatPktTime } from "@/lib/pktTime";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import { colors, radius, space, tapMin, type, layout, icon, motion } from "@/constants/theme";
import { toast } from "@/store/toastStore";
import { haptic } from "@/lib/haptics";
import {
  markJobAsAccepted,
  markJobAcceptQueued,
  rollbackJobAccept,
  recheckDispatchRing,
  silenceRingForAcceptAttempt,
} from "@/services/jobAssignmentAlert";
import type { Job } from "@/types";

const FILTERS = [
  { id: "All", label: "All" },
  { id: "Assigned", label: "Assigned" },
  { id: "Accepted", label: "Accepted" },
  { id: "InProgress", label: "In progress" },
  { id: "PartiallyCompleted", label: "Partially completed" },
  { id: "Completed", label: "Completed" },
] as const;

function JobsScreen() {
  const router = useRouter();
  const employee = useAuthStore((s) => s.employee);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("All");
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectMode, setSelectMode] = useState(false);
  const queryClient = useQueryClient();
  const isTechnician = employee?.role === "technician";
  const firstName = employee?.name?.trim().split(/\s+/)[0] ?? "there";

  const jobsQuery = useQuery({
    queryKey: ["jobs", employee?.id],
    enabled: !!employee?.id && isTechnician,
    queryFn: () => fetchJobs(employee!.id),
    retry: false,
  });

  const requestsQuery = useQuery({
    queryKey: ["requests", employee?.id],
    enabled: !!employee?.id && isTechnician,
    queryFn: () => fetchRequests(employee!.id),
    retry: false,
  });

  const unread = requestsQuery.data?.unreadCount ?? 0;

  const jobs: Job[] = useMemo(() => {
    const list = (jobsQuery.data ?? []).filter((j) => j.status !== "TechnicianReassigned");
    if (filter === "All") return list;
    if (filter === "Assigned") return list.filter((j) => j.status === "Assigned");
    if (filter === "Accepted") return list.filter((j) => j.status === "Accepted");
    if (filter === "InProgress") return list.filter((j) => j.status === "InProgress");
    if (filter === "PartiallyCompleted") {
      return list.filter(
        (j) =>
          j.status === "Paused" ||
          j.status === "PartiallyCompleted" ||
          String(j.status).toLowerCase().includes("partially") ||
          String(j.status).toLowerCase().includes("paused")
      );
    }
    if (filter === "Completed") {
      return list.filter((j) => isTechnicianDoneStatus(String(j.status)));
    }
    return list.filter((j) => j.status === filter);
  }, [jobsQuery.data, filter]);

  const assignedJobs = useMemo(
    () => jobs.filter((j) => j.status === "Assigned"),
    [jobs]
  );

  // Hardening C7: accept transitions previously carried NO idempotency
  // key — a retry after a lost response could double-apply server-side.
  // One key per job per screen session, reused across retries of the
  // same accept; cleared only on a confirmed (non-queued) success.
  const acceptKeysRef = useRef<Map<string, string>>(new Map());
  const acceptKeyFor = (jobId: string) => {
    let key = acceptKeysRef.current.get(jobId);
    if (!key) {
      key = newIdempotencyKey("accept");
      acceptKeysRef.current.set(jobId, key);
    }
    return key;
  };

  const acceptOneMutation = useMutation({
    mutationFn: async (jobId: string) => {
      setAcceptingId(jobId);
      // Mute the ring only while the attempt is in flight. Marking (and
      // the dispatch auto-response) happens after the ERP confirms, or
      // as an explicit QUEUED mark offline — never before, so a
      // definitive failure can't leave a silenced ring + false Accepted.
      const snapshot = await silenceRingForAcceptAttempt();
      try {
        const result = await transitionJob(
          jobId,
          {
            action: "accept",
            actor: employee?.name ?? "Technician",
            technicianId: employee?.id,
          },
          acceptKeyFor(jobId)
        );
        if (isQueuedOfflineResult(result)) {
          await markJobAcceptQueued(jobId);
        } else {
          await markJobAsAccepted(jobId, undefined, employee?.id);
        }
        return { jobId, result };
      } catch (err) {
        console.warn("[acceptOneMutation] error:", err);
        await rollbackJobAccept(jobId, undefined, employee?.id, snapshot);
        throw err;
      }
    },
    onSettled: () => setAcceptingId(null),
    onSuccess: async ({ jobId, result }) => {
      // Hardening C6: a queued accept is not an accepted job — say so.
      if (isQueuedOfflineResult(result)) {
        toast("Accept queued on this phone — not sent yet. It'll send when you're back online.", "error");
      } else {
        acceptKeysRef.current.delete(jobId);
        void haptic.success();
        toast("Job accepted!", "success");
      }
      await queryClient.invalidateQueries({ queryKey: ["jobs"] });
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
    },
    onError: (err: any) => {
      void haptic.error();
      const msg = err instanceof Error ? err.message : "Could not accept job";
      toast(msg, "error");
    },
  });

  const batchKeyRef = useRef<string | null>(null);
  const batchMutation = useMutation({
    mutationFn: async () => {
      if (!employee?.id) throw new Error("Sign in before accepting jobs.");
      const ids = [...selectedIds];
      const snapshot = await silenceRingForAcceptAttempt();
      try {
        if (!batchKeyRef.current) batchKeyRef.current = newIdempotencyKey("batch-accept");
        const result = await batchAcceptJobs(ids, employee.id, batchKeyRef.current);
        // Mark only on the ERP's answer: confirmed, or queued offline.
        for (const id of ids) {
          if (isQueuedOfflineResult(result)) {
            await markJobAcceptQueued(id);
          } else {
            await markJobAsAccepted(id, undefined, employee.id);
          }
        }
        return result;
      } catch (err) {
        for (const id of ids) {
          await rollbackJobAccept(
            id,
            undefined,
            undefined,
            snapshot?.jobId === id ? snapshot : null
          );
        }
        await recheckDispatchRing(employee.id);
        throw err;
      }
    },
    onSuccess: async (result) => {
      setSelectedIds([]);
      setSelectMode(false);
      if (isQueuedOfflineResult(result)) {
        toast("Accepts queued on this phone — not sent yet. They'll send when you're back online.", "error");
      } else {
        batchKeyRef.current = null;
        void haptic.success();
        toast("Jobs accepted!", "success");
      }
      await queryClient.invalidateQueries({ queryKey: ["jobs"] });
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
    },
    onError: (err: any) => {
      void haptic.error();
      const msg = err instanceof Error ? err.message : "Could not accept jobs";
      toast(msg, "error");
    },
  });

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  // Audit C3: `acceptingId` is set INSIDE mutationFn — after the tap — so
  // two rapid taps on the same card could both fire an accept PATCH before
  // state flushed. This ref guard is synchronous: the second tap is a
  // no-op the moment the first one lands.
  const acceptingRef = useRef<Set<string>>(new Set());
  const acceptMutateRef = useRef(acceptOneMutation.mutate);
  acceptMutateRef.current = acceptOneMutation.mutate;
  const handleAccept = useCallback((jobId: string) => {
    if (acceptingRef.current.has(jobId)) return;
    acceptingRef.current.add(jobId);
    acceptMutateRef.current(jobId, {
      onSettled: () => {
        acceptingRef.current.delete(jobId);
      },
    });
  }, []);

  // Audit P5: stable renderItem so memoised JobCards only re-render when
  // their own props change, not on every screen state change.
  const renderJobItem = useCallback(
    ({ item, index }: { item: Job; index: number }) => (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {selectMode && item.status === "Assigned" ? (
          <PressableScale
            onPress={() => toggleSelect(item.id)}
            style={{
              width: tapMin,
              height: tapMin,
              borderRadius: radius.md,
              borderWidth: 2,
              borderColor: selectedIds.includes(item.id) ? colors.primary : colors.border,
              backgroundColor: selectedIds.includes(item.id) ? colors.primary : "transparent",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "900" }}>
              {selectedIds.includes(item.id) ? "✓" : ""}
            </Text>
          </PressableScale>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <JobCard
            job={item}
            accepting={acceptingId === item.id}
            entranceDelay={Math.min(index, 5) * motion.stagger}
            onAccept={handleAccept}
          />
        </View>
      </View>
    ),
    [selectMode, selectedIds, acceptingId, handleAccept, toggleSelect]
  );

  const jobsCacheServedAt = useSyncStore((s) => s.jobsCacheServedAt);

  if (employee && !isTechnician) {
    return <Redirect href="/(tabs)/attendance" />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingHorizontal: layout.screen, paddingTop: layout.screenTop }}>
      <ScreenHeader
        title={`Hi, ${firstName}`}
        subtitle="Your assigned jobs — tap one to open it"
        right={
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Requests, ${unread} unread`}
            onPress={() => {
              void haptic.tap();
              router.push("/(tabs)/requests");
            }}
            style={{
              backgroundColor: unread > 0 ? colors.urgent : colors.surface,
              borderWidth: 1,
              borderColor: unread > 0 ? colors.urgent : colors.border,
              borderRadius: radius.md,
              paddingHorizontal: space.md,
              minHeight: tapMin,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Bell size={icon.control} strokeWidth={icon.stroke} color={unread > 0 ? "#fff" : colors.primary} />
            <Text
              style={{
                color: unread > 0 ? "#fff" : colors.text,
                fontWeight: "800",
                fontSize: 14,
              }}
            >
              {unread}
            </Text>
          </PressableScale>
        }
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          gap: space.sm,
          paddingVertical: 8,
          paddingHorizontal: layout.screen,
          alignItems: "center",
        }}
        style={{
          flexGrow: 0,
          flexShrink: 0,
          marginHorizontal: -layout.screen,
          marginBottom: space.md,
        }}
      >
        {FILTERS.map((f) => {
          const active = filter === f.id;
          return (
            <Chip
              key={f.id}
              label={f.label}
              selected={active}
              onPress={() => {
                void haptic.select();
                setFilter(f.id);
              }}
            />
          );
        })}
      </ScrollView>

      <SyncStatusBanner showOffline={false} />
      {jobsQuery.isError ? (
        <InlineBanner
          title="Couldn’t load jobs"
          detail="Pull down to try again, or check your connection."
          tone="error"
        />
      ) : null}

      {jobsCacheServedAt != null ? (
        <InlineBanner
          title="Offline — showing saved jobs"
          detail={`These are the jobs saved on this phone at ${formatPktTime(jobsCacheServedAt)}. Pull down to refresh when you're back online.`}
          tone="warn"
        />
      ) : null}

      {assignedJobs.length > 0 ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: space.md,
            gap: space.sm,
            flexWrap: "wrap",
          }}
        >
          <PressableScale
            onPress={() => {
              void haptic.select();
              setSelectMode((v) => !v);
              setSelectedIds([]);
            }}
            style={{
              paddingHorizontal: space.md,
              minHeight: tapMin,
              justifyContent: "center",
              borderRadius: radius.full,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: selectMode ? colors.primary : colors.surface,
            }}
          >
            <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14 }}>
              {selectMode ? "Cancel select" : "Select jobs"}
            </Text>
          </PressableScale>
          {selectMode ? (
            <PressableScale
              disabled={selectedIds.length === 0 || batchMutation.isPending}
              onPress={() => {
                void haptic.tap();
                batchMutation.mutate();
              }}
              style={{
                paddingHorizontal: space.lg,
                minHeight: tapMin,
                justifyContent: "center",
                borderRadius: radius.full,
                backgroundColor: selectedIds.length === 0 ? colors.surface : colors.primary,
                opacity: selectedIds.length === 0 ? 0.5 : 1,
              }}
            >
              <Text style={{ color: "#fff", fontWeight: "900", fontSize: 14 }}>
                {batchMutation.isPending
                  ? "Accepting..."
                  : "Accept " + selectedIds.length}
              </Text>
            </PressableScale>
          ) : (
            <Text style={{ color: colors.textDim, fontSize: 13 }}>
              {assignedJobs.length} waiting to accept
            </Text>
          )}
        </View>
      ) : null}

      {jobsQuery.isLoading ? (
        <LoadingCards label="Loading your jobs…" count={3} />
      ) : (
        <FlatList
          data={jobs}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={jobsQuery.isRefetching}
              onRefresh={() => jobsQuery.refetch()}
              tintColor={colors.focus}
              colors={[colors.focus]}
              progressBackgroundColor={colors.surfaceElevated}
            />
          }
          contentContainerStyle={{ paddingBottom: layout.screenBottom }}
          ListEmptyComponent={
            <EmptyState
              title="No jobs right now"
              message="Pull down to refresh, or try another filter."
              actionTitle="Refresh jobs"
              onAction={() => void jobsQuery.refetch()}
            />
          }
          renderItem={renderJobItem}
          extraData={selectedIds}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews
        />
      )}
    </View>
  );
}

export default withErrorBoundary(JobsScreen, "the jobs list");
