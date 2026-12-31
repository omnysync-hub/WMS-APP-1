import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, Image, Linking, RefreshControl, ScrollView, Text, View } from "react-native";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Bell, Briefcase, ChevronRight, HardHat, Package, Receipt } from "lucide-react-native";
import { tasksToAccept, useMyProjects } from "@/components/projects/ProjectsHome";
import { IconTile, SplitBar, tint } from "@/components/ui/Look";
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
import { colors, radius, space, tapMin, type, layout, icon } from "@/constants/theme";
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
          marginBottom: space.xl,
          gap: space.md,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, flex: 1, minWidth: 0 }}>
          <View style={{ width: 48, height: 48, borderRadius: radius.md, flexShrink: 0, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", padding: 4 }}>
            <Image source={require("@/assets/workman-logo.png")} style={{ width: "100%", height: "100%", resizeMode: "contain" }} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "700", fontSize: 16, lineHeight: 22 }}>Workman Services</Text>
            <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 19 }}>Field Operations</Text>
          </View>
        </View>

        <PressableScale
          onPress={() => router.push("/(tabs)/requests")}
          style={alertButton}
          accessibilityLabel={`${unread} unread requests`}
        >
          <Bell size={icon.row} color={colors.text} strokeWidth={icon.stroke} />
          {unread > 0 ? (
            <View style={{ minWidth: 24, height: 24, paddingHorizontal: 7, borderRadius: radius.full, backgroundColor: colors.urgent, alignItems: "center", justifyContent: "center" }}>
              <Text maxFontSizeMultiplier={1.2} style={{ color: "#fff", fontWeight: "700", fontSize: 13, lineHeight: 17 }}>{unread}</Text>
            </View>
          ) : null}
        </PressableScale>
      </View>

      <ScreenHeader
        clean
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
      {jobsQuery.isLoading ? null : (
        <Card style={{ marginBottom: layout.stack }}>
          <SplitBar
            label={`${summary.newJobs} new and ${summary.accepted} accepted`}
            parts={[{ value: summary.newJobs, color: tint.newJob }, { value: summary.accepted, color: colors.focus }]}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: space.md, marginTop: space.lg }}>
            {([
              ["New", summary.newJobs, tint.newJob],
              ["Accepted", summary.accepted, colors.focus],
              ["Today", summary.today, tint.today],
              ["This week", summary.week, tint.week],
            ] as const).map(([label, value, tone]) => (
              <View key={label} accessible accessibilityLabel={`${label}: ${value}`}>
                <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{value}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: space.xs }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tone }} />
                  <Text maxFontSizeMultiplier={1.25} style={{ color: colors.textMuted, fontSize: 14, lineHeight: 19 }}>{label}</Text>
                </View>
              </View>
            ))}
          </View>
        </Card>
      )}
      {projectsQuery.data?.length ? (
        <PressableScale
          onPress={() => router.push("/projects" as never)}
          accessibilityLabel={projectTasksWaiting ? `Projects. ${tasksToAccept(projectTasksWaiting)}` : "Projects"}
          style={projectsLink}
        >
          <IconTile><HardHat size={icon.row} color={colors.focus} strokeWidth={icon.stroke} /></IconTile>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: "700" }}>Projects</Text>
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
          <SectionHeader title="Money & materials" small />
          <Card style={{ gap: space.lg }}>
            {([
              [Package, "Issued job value", summary.inventoryValue],
              [Receipt, "Payment target", summary.paymentTarget],
            ] as const).map(([Icon, label, value]) => (
              <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                <IconTile><Icon size={icon.control} color={colors.focus} strokeWidth={icon.stroke} /></IconTile>
                <Text style={{ flex: 1, color: colors.textMuted, fontSize: 16, lineHeight: 22 }}>{label}</Text>
                <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{money(value)}</Text>
              </View>
            ))}
            <Text style={{ color: colors.textMuted, fontSize: 13.5, lineHeight: 19 }}>Estimated amount to collect. The final amount appears when you finish the job.</Text>
          </Card>

          <PressableScale onPress={() => router.push("/(tabs)")} style={primaryLink}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, flex: 1, minWidth: 0 }}>
              <Briefcase size={icon.row} color="#fff" strokeWidth={icon.stroke} />
              <View>
                <Text style={{ color: "#fff", fontWeight: "700", fontSize: 17 }}>Open all jobs</Text>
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

const alertButton = { minWidth: tapMin, minHeight: tapMin, borderRadius: radius.md, backgroundColor: colors.surfaceElevated, flexDirection: "row" as const, gap: space.sm, alignItems: "center" as const, justifyContent: "center" as const, paddingHorizontal: 14 };
// Action button sitting directly under an InlineBanner (which already
// carries marginBottom) — pulled up so banner + action read as one unit.
const bannerAction = { marginTop: -space.sm, marginBottom: space.lg, minHeight: tapMin, borderRadius: radius.md, backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border, alignItems: "center" as const, justifyContent: "center" as const, paddingHorizontal: space.lg };
const bannerActionText = { color: colors.text, fontWeight: "800" as const, fontSize: 15, lineHeight: 20, textAlign: "center" as const, flexShrink: 1 };
const projectsLink = { marginBottom: layout.stack, minHeight: 76, gap: space.md, borderRadius: radius.lg, backgroundColor: colors.surfaceCard, borderWidth: 1, borderColor: colors.borderCard, paddingHorizontal: space.lg, paddingVertical: space.md, flexDirection: "row" as const, alignItems: "center" as const };
const primaryLink = { marginTop: space.xl, minHeight: 80, gap: space.md, borderRadius: radius.lg, backgroundColor: colors.primary, paddingHorizontal: space.lg, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const };

export default withErrorBoundary(DashboardScreen, "the home screen");
