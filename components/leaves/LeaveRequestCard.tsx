import { memo } from "react";
import { Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { CalendarDays } from "lucide-react-native";
import { IconTile } from "@/components/ui/Look";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { colors, icon, space } from "@/constants/theme";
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
  divided,
  onPress,
}: {
  request: LeaveRequest;
  divided?: boolean;
  onPress?: () => void;
}) {
  const start = dayLabel(request.startDate);
  const end = dayLabel(request.endDate);
  const name = typeName(request);
  const days = request.daysCount;
  return (
    <PressableScale onPress={onPress} accessibilityLabel={`${name}, ${start}, ${request.status}`} style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, borderTopWidth: divided ? 1 : 0, borderTopColor: colors.divider }}>
      <IconTile><CalendarDays size={icon.row} strokeWidth={icon.stroke} color={colors.focus} /></IconTile>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: colors.text, fontWeight: "600", fontSize: 16, lineHeight: 22 }}>{name}{days != null ? `, ${days} ${days === 1 ? "day" : "days"}` : ""}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>{start === end ? start : `${start} to ${end}`}</Text>
        {request.reason ? <Text numberOfLines={2} style={{ color: colors.textDim, fontSize: 14, lineHeight: 20 }}>{request.reason}</Text> : null}
      </View>
      <StatusBadge label={request.status ? request.status[0].toUpperCase() + request.status.slice(1) : ""} />
    </PressableScale>
  );
});
