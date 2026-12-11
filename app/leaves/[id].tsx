import { Text, View } from "react-native";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { LoadingCards } from "@/components/ui/Skeleton";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Card } from "@/components/ui/Card";
import { fetchLeaves } from "@/services/leavesService";
import { useAuthStore } from "@/store/authStore";
import { colors, layout, space, type } from "@/constants/theme";
import { formatPktDate, formatPktDateTime } from "@/lib/pktTime";
import type { LeaveRequest } from "@/types";

/** A leave's calendar day, rendered in Pakistan time ("28 Nov 2026"). */
function dayLabel(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : formatPktDate(date);
}

export default function LeaveDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const employee = useAuthStore((s) => s.employee);

  const query = useQuery({
    queryKey: ["leaves", employee?.id],
    enabled: !!employee?.id,
    queryFn: () => fetchLeaves(employee!.id),
  });

  const request = (query.data?.requests as LeaveRequest[] | undefined)?.find(
    (r) => r.id === id
  );

  if (query.isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, padding: layout.screen, paddingTop: layout.screenTop }}>
        <LoadingCards label="Loading leave request…" count={2} />
      </View>
    );
  }

  if (!request) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, padding: layout.screen, paddingTop: layout.screenTop }}>
        {query.isError ? (
          <>
            <InlineBanner
              title="Couldn't load this leave request"
              detail="Check your connection, then try again."
              tone="error"
            />
            <Button title="Try again" onPress={() => void query.refetch()} />
          </>
        ) : (
          <EmptyState
            title="Leave request not found"
            message="It may have been removed, or it belongs to another account."
          />
        )}
      </View>
    );
  }

  const typeName =
    typeof request.leaveType === "string"
      ? request.leaveType
      : request.leaveType?.name ?? "Leave";

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, padding: layout.screen, paddingTop: layout.screenTop }}>
      <Card>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800" }}>{typeName}</Text>
          <StatusBadge label={request.status} />
        </View>
        <Text style={{ color: colors.textMuted, marginTop: space.md, ...type.subtitle }}>
          {dayLabel(request.startDate)} → {dayLabel(request.endDate)}
        </Text>
        {request.daysCount != null && (
          <Text style={{ color: colors.textDim, marginTop: space.sm, ...type.bodySmall }}>{request.daysCount} day(s)</Text>
        )}
        <Text style={{ color: colors.text, marginTop: space.lg, ...type.body }}>{request.reason}</Text>
        {!!request.approvedBy && (
          <Text style={{ color: colors.primary, marginTop: space.lg, ...type.bodySmall, fontWeight: "700" }}>
            Decided by: {request.approvedBy}
          </Text>
        )}
        <Text style={{ color: colors.textDim, marginTop: 12, fontSize: 13 }}>
          Submitted {formatPktDateTime(request.createdAt)}
        </Text>
      </Card>
    </View>
  );
}
