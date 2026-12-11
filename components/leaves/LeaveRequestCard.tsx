import { memo } from "react";
import { Pressable, Text, View } from "react-native";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { colors } from "@/constants/theme";
import { formatPktDate } from "@/lib/pktTime";
import type { LeaveRequest } from "@/types";

/** A leave's calendar day, rendered in Pakistan time ("28 Nov 2026"). */
function dayLabel(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : formatPktDate(date);
}

function typeName(req: LeaveRequest) {
  if (typeof req.leaveType === "string") return req.leaveType;
  return req.leaveType?.name ?? "Leave";
}

// Hardening B12: memoised — the leaves list re-renders on every query
// state change; cards now rebuild only when their own request changes.
export const LeaveRequestCard = memo(function LeaveRequestCard({
  request,
  onPress,
}: {
  request: LeaveRequest;
  onPress?: () => void;
}) {
  const start = dayLabel(request.startDate);
  const end = dayLabel(request.endDate);
  return (
    <Pressable onPress={onPress}>
      <Card style={{ marginBottom: 10 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ color: colors.text, fontWeight: "800", flex: 1, fontSize: 16 }}>
            {typeName(request)}
          </Text>
          <StatusBadge label={request.status} />
        </View>
        <Text style={{ color: colors.textMuted, marginTop: 6, fontSize: 14 }}>
          {start} → {end}
          {request.daysCount != null ? ` · ${request.daysCount}d` : ""}
        </Text>
        {!!request.reason && (
          <Text style={{ color: colors.textDim, marginTop: 6, fontSize: 13 }} numberOfLines={2}>
            {request.reason}
          </Text>
        )}
      </Card>
    </Pressable>
  );
});
