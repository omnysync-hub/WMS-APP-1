import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SyncStatusBanner } from "@/components/ui/SyncStatusBanner";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { LoadingCards } from "@/components/ui/Skeleton";
import { Button as TamaguiButton } from "tamagui";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Plus } from "lucide-react-native";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { LeaveBalanceCard } from "@/components/leaves/LeaveBalanceCard";
import { LeaveRequestCard } from "@/components/leaves/LeaveRequestCard";
import { LeaveCalendar } from "@/components/leaves/LeaveCalendar";
import { fetchLeaves } from "@/services/leavesService";
import { useAuthStore } from "@/store/authStore";
import { colors, type, layout, icon, space, depth } from "@/constants/theme";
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
  const unpaidUsed = balances.unpaid?.used ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: 104 }}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            onRefresh={() => query.refetch()}
            tintColor={colors.focus} colors={[colors.focus]} progressBackgroundColor={colors.surfaceElevated}
          />
        }
      >
        <ScreenHeader title="Leave Portal" subtitle="Balances, applications & holidays" />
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
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: layout.stack }}>
              <LeaveBalanceCard title="Annual" balance={balances.annual} />
              <LeaveBalanceCard title="Casual" balance={balances.casual} />
              <LeaveBalanceCard title="Sick" balance={balances.sick} />
              <LeaveBalanceCard
                title="Unpaid / LWP"
                balance={
                  balances.unpaid ?? {
                    leaveTypeId: "unpaid",
                    name: "Unpaid",
                    allocated: 0,
                    used: unpaidUsed,
                    remaining: 0,
                  }
                }
              />
            </View>

            <SectionHeader title="Requests" />
            {requests.length === 0 ? (
              <EmptyState icon={<CalendarDays size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />} title="No leave requests yet" message="Tap the + button to apply for leave." actionTitle="Apply for leave" onAction={() => router.push("/leaves/apply")} />
            ) : (
              requests.map((r) => (
                <LeaveRequestCard
                  key={r.id}
                  request={r}
                  onPress={() => router.push(`/leaves/${r.id}`)}
                />
              ))
            )}

            <View style={{ marginTop: layout.section }}>
              <LeaveCalendar holidays={holidays} />
            </View>
          </>
        )}
      </ScrollView>

      {/* Real Tamagui Button as glowing FAB. */}
      <TamaguiButton
        transition="bouncy"
        scale="1 press:0.9"
        onPress={() => router.push("/leaves/apply")}
        accessibilityLabel="Apply for leave"
        accessibilityRole="button"
        position="absolute"
        r={layout.screen}
        b={28}
        width={64}
        height={64}
        rounded={22}
        bg={colors.primary}
        shadowColor={colors.primary}
        shadowOpacity={0.6}
        shadowRadius={18}
        shadowOffset={{ width: 0, height: 8 }}
                icon={<Plus color={colors.onPrimary} size={28} strokeWidth={2.8} />}
      />
    </View>
  );
}
