import { useMemo } from "react";
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Bell, Briefcase, ChevronRight, Package, Receipt } from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { fetchJobs } from "@/services/jobsService";
import { fetchRequests } from "@/services/requestsService";
import { useAuthStore } from "@/store/authStore";
import { useSyncStore } from "@/store/syncStore";
import { colors, radius, space, tapMin, type } from "@/constants/theme";
import { calculateJobBilling, isTechnicianDoneStatus } from "@/lib/jobLineFormat";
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
      contentContainerStyle={{ padding: space.lg, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={jobsQuery.isRefetching} onRefresh={() => jobsQuery.refetch()} tintColor={colors.primary} />}
    >
      {/* Brand Bar */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: space.lg,
          paddingBottom: space.sm,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              backgroundColor: "#FFFFFF",
              alignItems: "center",
              justifyContent: "center",
              padding: 4,
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.15,
              shadowRadius: 4,
              elevation: 3,
            }}
          >
            <Image
              source={require("@/assets/workman-logo.png")}
              style={{ width: "100%", height: "100%", resizeMode: "contain" }}
            />
          </View>
          <View>
            <Text style={{ color: colors.text, fontWeight: "900", fontSize: 15, letterSpacing: 0.5 }}>
              WORKMAN SERVICES
            </Text>
            <Text style={{ color: colors.textDim, fontSize: 11, fontWeight: "600" }}>
              Field Operations
            </Text>
          </View>
        </View>

        <Pressable
          onPress={() => router.push("/(tabs)/requests")}
          style={alertButton}
          accessibilityLabel={`${unread} unread requests`}
        >
          <Bell size={18} color="#fff" />
          {unread > 0 ? (
            <Text style={{ color: "#fff", fontWeight: "900", fontSize: 13 }}>{unread}</Text>
          ) : null}
        </Pressable>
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
      {jobsQuery.isLoading ? <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: 48 }} /> : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
            {[
              ["New", summary.newJobs, colors.urgent],
              ["Accepted", summary.accepted, colors.primary],
              ["Today", summary.today, colors.high],
              ["This week", summary.week, colors.success],
            ].map(([label, value, tone]) => (
              <Card key={String(label)} style={{ width: "47%", minHeight: 104, borderTopWidth: 3, borderTopColor: String(tone) }}>
                <Text style={{ color: colors.textDim, ...type.label }}>{label}</Text>
                <Text style={{ color: colors.text, fontSize: 30, fontWeight: "900", marginTop: 8 }}>{value}</Text>
              </Card>
            ))}
          </View>

          <Text style={{ color: colors.text, ...type.title, marginTop: space.xl, marginBottom: space.md }}>{"Money & materials"}</Text>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Card style={{ minHeight: 122 }}>
                <Package size={22} color={colors.high} />
                <Text style={{ color: colors.textDim, ...type.caption, marginTop: 10 }}>Issued job value</Text>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: "900", marginTop: 4 }}>{money(summary.inventoryValue)}</Text>
              </Card>
            </View>
            <View style={{ flex: 1 }}>
              <Card style={{ minHeight: 122 }}>
                <Receipt size={22} color={colors.success} />
                <Text style={{ color: colors.textDim, ...type.caption, marginTop: 10 }}>Payment target</Text>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: "900", marginTop: 4 }}>{money(summary.paymentTarget)}</Text>
              </Card>
            </View>
          </View>
          <Text style={{ color: colors.textDim, fontSize: 11, lineHeight: 16, marginTop: 8 }}>Estimated amount to collect. The final amount appears when you finish the job.</Text>

          <Pressable onPress={() => router.push("/(tabs)")} style={primaryLink}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Briefcase size={22} color="#fff" />
              <View>
                <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>Open all jobs</Text>
                <Text style={{ color: "#D1FAE5", fontSize: 12, marginTop: 2 }}>{summary.active.length} active jobs</Text>
              </View>
            </View>
            <ChevronRight size={22} color="#fff" />
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}

const alertButton = { minWidth: tapMin, minHeight: tapMin, borderRadius: radius.md, backgroundColor: colors.urgent, flexDirection: "row" as const, gap: 6, alignItems: "center" as const, justifyContent: "center" as const, paddingHorizontal: 12 };
const primaryLink = { marginTop: space.xl, minHeight: 76, borderRadius: radius.lg, backgroundColor: colors.primary, paddingHorizontal: space.lg, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const };

export default withErrorBoundary(DashboardScreen, "the home screen");
