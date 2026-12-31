import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, Image, Linking, RefreshControl, ScrollView, Text, View } from "react-native";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Bell, Briefcase, ChevronRight, HardHat, Package, Receipt } from "lucide-react-native";
import { tasksToAccept, useMyProjects } from "@/components/projects/ProjectsHome";
import { Card } from "@/components/ui/Card";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { fetchJobs } from "@/services/jobsService";
import { fetchRequests } from "@/services/requestsService";
import { useAuthStore } from "@/store/authStore";
import { useSyncStore } from "@/store/syncStore";
import {
  getPushPermissionState,
  getPushStatus,
  registerForPushNotifications,
} from "@/services/pushNotificationService";
import { useTelemetryStatusStore } from "@/services/telemetryStatus";
import {
  hydrateTelemetryStatus,
  reconcileTelemetryWithServer,
  retryPendingTelemetryStop,
  stopTelemetry,
} from "@/services/telemetryService";
import { colors, radius, space, tapMin, type, layout, icon, motion, depth } from "@/constants/theme";
import { calculateJobBilling, isTechnicianDoneStatus } from "@/lib/jobLineFormat";
import { isFinished } from "@/lib/projectText";
import { addPktDays, formatPktTime, pktDateKey, pktWeekStartKey } from "@/lib/pktTime";
import { withErrorBoundary } from "@/components/ui/AppErrorBoundary";
import type { Job } from "@/types";

function sameDay(value: string | null | undefined, date: Date) {
  if (!value) return false;
  // Same Pakistan calendar day — the device's own timezone never decides
  // what counts as "today" for work data.
  const key = pktDateKey(value);
  return key !== "" && key === pktDateKey(date);
}

function money(value: number) {
  return `PKR ${Math.round(value).toLocaleString()}`;
}

function DashboardScreen() {
  const router = useRouter();
  const employee = useAuthStore((s) => s.employee);
  const failedSyncCount = useSyncStore((s) => s.failedCount);
  const pendingSyncCount = useSyncStore((s) => s.pendingCount);
  const dbRecovered = useSyncStore((s) => s.dbRecovered);
  const jobsCacheServedAt = useSyncStore((s) => s.jobsCacheServedAt);
  const isTechnician = employee?.role === "technician";

  // Audit fix 5(b): push-registration failure used to be recorded but
  // shown nowhere — a technician with alerts off simply never heard
  // about new jobs with the app closed. Surface it here: live OS
  // permission (catches "turned off in settings later") + the recorded
  // registration outcome (token unsaved / setup failed / never ran).
  const [pushProblem, setPushProblem] = useState<"permission" | "unsaved" | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const checkPush = useCallback(async () => {
    const [permission, status] = await Promise.all([
      getPushPermissionState(),
      getPushStatus(),
    ]);
    if (permission === "denied") {
      // Turned off (or refused) — only phone Settings can turn it back on.
      setPushProblem("permission");
    } else if (permission === "undetermined") {
      // Never asked yet — retrying registration shows the OS prompt.
      setPushProblem("unsaved");
    } else if (status && !status.ok) {
      // Emulator-only failure is a dev artifact, not a technician problem.
      setPushProblem(
        status.detail.startsWith("Push needs a real phone") ? null : "unsaved"
      );
    } else if (!status) {
      // Registration never recorded an outcome (e.g. it died before the
      // status write existed) — treat as not connected, retry fixes it.
      setPushProblem("unsaved");
    } else {
      setPushProblem(null);
    }
  }, []);

  // Audit fix 5(d): telemetry start/stop failures, recorded by
  // telemetryService in the status store.
  const telemetryState = useTelemetryStatusStore((s) => s.state);
  const [telemetryBusy, setTelemetryBusy] = useState(false);

  useEffect(() => {
    // A stop that could not be confirmed last session re-raises its
    // banner and is retried now (next-launch stop attempt).
    void hydrateTelemetryStatus().then(() => retryPendingTelemetryStop());
  }, []);

  useFocusEffect(
    useCallback(() => {
      void checkPush();
    }, [checkPush])
  );

  useEffect(() => {
    // Returning from phone Settings does not refocus the screen — recheck
    // push permission when the app comes back to the foreground.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void checkPush();
    });
    return () => sub.remove();
  }, [checkPush]);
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

  // Projects live beside jobs: shown only to people the office put on one.
  const projectsQuery = useMyProjects();
  const openProjects = (projectsQuery.data ?? []).filter((p) => !isFinished(p));
  const projectTasksWaiting = openProjects.reduce((n, p) => n + (p.pendingTaskAccepts ?? 0), 0);

  const summary = useMemo(() => {
    const jobs = (jobsQuery.data ?? []).filter((j) => j.status !== "TechnicianReassigned");
    const now = new Date();
    // The dashboard week is the Pakistan week (Monday-start) containing
    // today PKT, compared by PKT day key — not the device's local week.
    const weekStartKey = pktWeekStartKey(now);
    const weekEndKey = addPktDays(weekStartKey, 7);
    const active = jobs.filter((j) => !isTechnicianDoneStatus(String(j.status)) && j.status !== "Cancelled");
    return {
      jobs,
      active,
      newJobs: jobs.filter((j) => j.status === "Assigned").length,
      accepted: jobs.filter((j) => j.status === "Accepted").length,
      today: jobs.filter((j) => sameDay(j.createdAt, now)).length,
      week: jobs.filter((j) => {
        const value = j.createdAt;
        if (!value) return false;
        const key = pktDateKey(value);
        return key !== "" && key >= weekStartKey && key < weekEndKey;
      }).length,
      inventoryValue: active.reduce((sum, j) => sum + calculateJobBilling(j).issuedMaterialsValue, 0),
      paymentTarget: active.reduce((sum, j) => sum + calculateJobBilling(j).netTotal, 0),
    };
  }, [jobsQuery.data]);

  if (employee && !isTechnician) return <Redirect href="/(tabs)/attendance" />;
  const firstName = employee?.name?.trim().split(/\s+/)[0] ?? "there";
  const unread = requestsQuery.data?.unreadCount ?? 0;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      refreshControl={<RefreshControl refreshing={jobsQuery.isRefetching} onRefresh={() => jobsQuery.refetch()} tintColor={colors.focus} colors={[colors.focus]} progressBackgroundColor={colors.surfaceElevated} />}
    >
      {/* Brand Bar */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: space.lg,
          paddingBottom: space.md,
          gap: space.md,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, flex: 1, minWidth: 0 }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: radius.md,
              flexShrink: 0,
              backgroundColor: "#FFFFFF",
              alignItems: "center",
              justifyContent: "center",
              padding: 4,
              ...depth.card,
            }}
          >
            <Image
              source={require("@/assets/workman-logo.png")}
              style={{ width: "100%", height: "100%", resizeMode: "contain" }}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "900", fontSize: 15, lineHeight: 20, letterSpacing: 0.5 }}>
              WORKMAN SERVICES
            </Text>
            <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "600" }}>
              Field Operations
            </Text>
          </View>
        </View>

        <PressableScale
          onPress={() => router.push("/(tabs)/requests")}
          style={alertButton}
          accessibilityLabel={`${unread} unread requests`}
        >
          <Bell size={icon.control} color="#fff" strokeWidth={icon.stroke} />
          {unread > 0 ? (
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 14 }}>{unread}</Text>
          ) : null}
        </PressableScale>
      </View>

      <ScreenHeader
        title={`Good day, ${firstName}`}
        subtitle="Here is your field work at a glance."
      />

      {jobsQuery.isError ? (
        <InlineBanner
          title="Dashboard unavailable"
          detail={
            jobsQuery.error instanceof Error
              ? jobsQuery.error.message
              : "Pull down to try again."
          }
          tone="error"
        />
      ) : null}
      {failedSyncCount > 0 ? (
        <InlineBanner
          title={`${failedSyncCount} offline action${failedSyncCount === 1 ? "" : "s"} couldn't be sent`}
          detail="The server rejected them, so they were kept on this phone instead of being lost. Please tell the office — they can see what needs re-doing."
          tone="error"
        />
      ) : null}
      {dbRecovered ? (
        <InlineBanner
          title="App storage was repaired"
          detail="A storage problem on this phone forced the app to rebuild its local data. Anything that hadn't synced yet may need re-doing — please tell the office."
          tone="error"
        />
      ) : null}
      {pendingSyncCount > 0 ? (
        <InlineBanner
          title={`${pendingSyncCount} action${pendingSyncCount === 1 ? "" : "s"} waiting to send`}
          detail="Saved on this phone — they'll send automatically when you're back online."
          tone="warn"
        />
      ) : null}
      {jobsCacheServedAt != null ? (
        <InlineBanner
          title="Offline — showing saved jobs"
          detail={`Job counts below are from the jobs saved on this phone at ${formatPktTime(jobsCacheServedAt)}.`}
          tone="warn"
        />
      ) : null}
      {telemetryState === "stop-failed" ? (
        <>
          <InlineBanner
            title="Location tracking may still be on"
            detail="You are off shift, but this phone couldn't confirm that location tracking stopped. Tap below to try again — if this message stays, please tell the office."
            tone="error"
          />
          <PressableScale
            style={bannerAction}
            disabled={telemetryBusy}
            accessibilityLabel="Try stopping location tracking again"
            onPress={() => {
              setTelemetryBusy(true);
              void stopTelemetry().catch(() => {}).finally(() => setTelemetryBusy(false));
            }}
          >
            <Text style={bannerActionText}>
              {telemetryBusy ? "Trying…" : "Try stopping tracking again"}
            </Text>
          </PressableScale>
        </>
      ) : null}
      {telemetryState === "start-failed" ? (
        <>
          <InlineBanner
            title="Location tracking couldn't start"
            detail="If you are on shift, your location isn't being recorded — please tell the office. Tap below to try again."
            tone="error"
          />
          <PressableScale
            style={bannerAction}
            disabled={telemetryBusy || !employee?.id}
            accessibilityLabel="Try starting location tracking again"
            onPress={() => {
              if (!employee?.id) return;
              setTelemetryBusy(true);
              // Reconcile (not a blind start): the server's shift state
              // decides, so this can never start tracking off-shift.
              void reconcileTelemetryWithServer(employee.id)
                .catch(() => {})
                .finally(() => setTelemetryBusy(false));
            }}
          >
            <Text style={bannerActionText}>
              {telemetryBusy ? "Trying…" : "Try again"}
            </Text>
          </PressableScale>
        </>
      ) : null}
      {pushProblem != null ? (
        <>
          <InlineBanner
            title="Job alerts are off"
            detail="You won't be notified of new jobs when the app is closed."
            tone="warn"
          />
          {pushProblem === "permission" ? (
            <PressableScale
              style={bannerAction}
              accessibilityLabel="Open phone settings to turn on job alerts"
              onPress={() => void Linking.openSettings().catch(() => {})}
            >
              <Text style={bannerActionText}>Open phone settings</Text>
            </PressableScale>
          ) : (
            <PressableScale
              style={bannerAction}
              disabled={pushBusy || !employee?.id}
              accessibilityLabel="Try connecting job alerts again"
              onPress={() => {
                if (!employee?.id) return;
                setPushBusy(true);
                void registerForPushNotifications(employee.id)
                  .then(() => checkPush())
                  .catch(() => {})
                  .finally(() => setPushBusy(false));
              }}
            >
              <Text style={bannerActionText}>
                {pushBusy ? "Trying…" : "Try connecting alerts again"}
              </Text>
            </PressableScale>
          )}
        </>
      ) : null}
      {projectsQuery.data?.length ? (
        <PressableScale
          onPress={() => router.push("/projects" as never)}
          accessibilityLabel={projectTasksWaiting ? `Projects. ${tasksToAccept(projectTasksWaiting)}` : "Projects"}
          style={projectsLink}
        >
          <HardHat size={icon.row} color={colors.focus} strokeWidth={icon.stroke} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.text, ...type.heading }}>Projects</Text>
            <Text style={{ color: projectTasksWaiting ? colors.warning : colors.textMuted, ...type.bodySmall }}>
              {projectTasksWaiting
                ? tasksToAccept(projectTasksWaiting)
                : openProjects.length
                  ? `${openProjects.length} open`
                  : "All finished"}
            </Text>
          </View>
          <ChevronRight size={icon.row} color={colors.textDim} strokeWidth={icon.stroke} />
        </PressableScale>
      ) : null}
      {jobsQuery.isLoading ? <LoadingCards label="Loading your field work…" count={3} /> : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
            {[
              ["New", summary.newJobs, colors.urgent],
              ["Accepted", summary.accepted, colors.primary],
              ["Today", summary.today, colors.high],
              ["This week", summary.week, colors.success],
            ].map(([label, value, tone], index) => (
              <Card key={String(label)} entranceDelay={index * motion.stagger} style={{ flexGrow: 1, flexBasis: "46%", minWidth: 132, minHeight: 112, borderTopWidth: 3, borderTopColor: String(tone) }}>
                <Text style={{ color: colors.textDim, ...type.label }}>{label}</Text>
                <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontSize: 30, lineHeight: 36, fontWeight: "900", marginTop: space.sm, fontVariant: ["tabular-nums"] }}>{value}</Text>
              </Card>
            ))}
          </View>

          <SectionHeader title="Money & materials" />
          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Card entranceDelay={motion.stagger} style={{ minHeight: 128 }}>
                <Package size={icon.row} color={colors.high} />
                <Text style={{ color: colors.textDim, ...type.caption, marginTop: 10 }}>Issued job value</Text>
                <Text style={{ color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: "900", marginTop: space.xs, fontVariant: ["tabular-nums"] }}>{money(summary.inventoryValue)}</Text>
              </Card>
            </View>
            <View style={{ flex: 1 }}>
              <Card entranceDelay={motion.stagger * 2} style={{ minHeight: 128 }}>
                <Receipt size={icon.row} color={colors.success} />
                <Text style={{ color: colors.textDim, ...type.caption, marginTop: 10 }}>Payment target</Text>
                <Text style={{ color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: "900", marginTop: space.xs, fontVariant: ["tabular-nums"] }}>{money(summary.paymentTarget)}</Text>
              </Card>
            </View>
          </View>
          <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 16, marginTop: 8 }}>Estimated amount to collect. The final amount appears when you finish the job.</Text>

          <PressableScale onPress={() => router.push("/(tabs)")} style={primaryLink}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, flex: 1, minWidth: 0 }}>
              <Briefcase size={icon.row} color="#fff" strokeWidth={icon.stroke} />
              <View>
                <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>Open all jobs</Text>
                <Text style={{ color: "#D1FAE5", fontSize: 13, marginTop: 2 }}>{summary.active.length} active jobs</Text>
              </View>
            </View>
            <ChevronRight size={icon.row} color="#fff" strokeWidth={icon.stroke} />
          </PressableScale>
        </>
      )}
    </ScrollView>
  );
}

const alertButton = { minWidth: tapMin, minHeight: tapMin, borderRadius: radius.md, backgroundColor: colors.urgent, flexDirection: "row" as const, gap: 6, alignItems: "center" as const, justifyContent: "center" as const, paddingHorizontal: 12 };
// Action button sitting directly under an InlineBanner (which already
// carries marginBottom) — pulled up so banner + action read as one unit.
const bannerAction = { marginTop: -space.sm, marginBottom: space.lg, minHeight: tapMin, borderRadius: radius.md, backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border, alignItems: "center" as const, justifyContent: "center" as const, paddingHorizontal: space.lg };
const bannerActionText = { color: colors.text, fontWeight: "800" as const, fontSize: 15, lineHeight: 20, textAlign: "center" as const, flexShrink: 1 };
const projectsLink = { marginBottom: space.lg, minHeight: 76, gap: space.md, borderRadius: radius.lg, backgroundColor: colors.surfaceCard, borderWidth: 1, borderColor: colors.borderCard, paddingHorizontal: space.lg, paddingVertical: space.md, flexDirection: "row" as const, alignItems: "center" as const };
const primaryLink = { marginTop: space.xl, minHeight: 80, gap: space.md, borderRadius: radius.lg, backgroundColor: colors.primary, paddingHorizontal: space.lg, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const };

export default withErrorBoundary(DashboardScreen, "the home screen");
