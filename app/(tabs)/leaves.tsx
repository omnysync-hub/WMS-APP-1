import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SyncStatusBanner } from "@/components/ui/SyncStatusBanner";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { LoadingCards } from "@/components/ui/Skeleton";
import { Card } from "@/components/ui/Card";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Plus } from "lucide-react-native";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { LeaveBalanceCard } from "@/components/leaves/LeaveBalanceCard";
import { LeaveRequestCard } from "@/components/leaves/LeaveRequestCard";
import { LeaveCalendar } from "@/components/leaves/LeaveCalendar";
import { fetchLeaves } from "@/services/leavesService";
import { useAuthStore } from "@/store/authStore";
import { colors, layout, icon, space } from "@/constants/theme";
import type { LeaveRequest } from "@/types";

export default function LeavesScreen() {
  const router = useRouter();
  const employee = useAuthStore((s) => s.employee);

  const query = useQuery({
    queryKey: ["leaves", employee?.id],
    enabled: !!employee?.id,
    queryFn: () => fetchLeaves(employee!.id),
  });

  const balances = query.data?.balances ?? {};
  const requests: LeaveRequest[] = query.data?.requests ?? [];
  const holidays = query.data?.holidays ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.section }}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            onRefresh={() => query.refetch()}
            tintColor={colors.focus} colors={[colors.focus]} progressBackgroundColor={colors.surfaceElevated}
          />
        }
      >
        <ScreenHeader clean title="Leave" subtitle="Your balance, requests and holidays." />
        <SyncStatusBanner />

        {query.isLoading ? (
          <LoadingCards label="Loading leave balances…" count={2} />
        ) : query.isError ? (
          <>
            <InlineBanner title="Couldn't load leave" detail="Your balances and requests are temporarily unavailable. Check your connection, then try again." tone="error" />
            <Button title="Try again" onPress={() => void query.refetch()} />
          </>
        ) : (
          <>
            <Card style={{ flexDirection: "row", paddingHorizontal: space.sm }}>
              <LeaveBalanceCard title="Annual" balance={balances.annual} />
              <LeaveBalanceCard title="Casual" balance={balances.casual} />
              <LeaveBalanceCard title="Sick" balance={balances.sick} />
              <LeaveBalanceCard title="Unpaid" balance={balances.unpaid} unpaid />
            </Card>

            <SectionHeader small title="Requests" />
            {requests.length === 0 ? (
              <EmptyState icon={<CalendarDays size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />} title="No leave requests yet" message="Tap Apply for leave below to ask for a day off." />
            ) : (
              <Card style={{ paddingVertical: space.xs, paddingHorizontal: layout.rowPadding }}>
                {requests.map((r, i) => (
                  <LeaveRequestCard key={r.id} request={r} divided={i > 0} onPress={() => router.push(`/leaves/${r.id}`)} />
                ))}
              </Card>
            )}

            <LeaveCalendar holidays={holidays} />
          </>
        )}
      </ScrollView>

      <View style={{ paddingHorizontal: layout.screen, paddingVertical: space.md, borderTopWidth: 1, borderTopColor: colors.divider, backgroundColor: colors.background }}>
        <Button title="Apply for leave" icon={<Plus color={colors.onPrimary} size={icon.control} strokeWidth={2.6} />} onPress={() => router.push("/leaves/apply")} />
      </View>
    </View>
  );
}
