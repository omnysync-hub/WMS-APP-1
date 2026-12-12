import { memo } from "react";
import { Text, View } from "react-native";
import { Clock3 } from "lucide-react-native";
import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { colors, icon, layout, radius, space, type } from "@/constants/theme";
import { asStr } from "@/lib/coerce";
import { formatPktDate, formatPktTime } from "@/lib/pktTime";
import { isCheckOutLog } from "@/services/attendanceService";
import type { AttendanceLog } from "@/types";

function statusLabel(log: AttendanceLog) {
  if (log.flaggedForReview || log.result === "flagged") return "Flagged";
  if (log.result === "pass" || log.withinGeofence) return "Accepted";
  if (log.result === "fail") return "Rejected";
  return log.result ?? "Recorded";
}

function statusTone(log: AttendanceLog) {
  const label = statusLabel(log);
  if (label === "Flagged") return "high";
  if (label === "Accepted") return "Accepted";
  if (label === "Rejected") return "Rejected";
  return "Paused";
}

const PunchLogRow = memo(function PunchLogRow({ item }: { item: AttendanceLog }) {
  const when = new Date(item.timestamp);
  const zoneName = item.geofenceZone?.name ?? "—";
  const checkOut = isCheckOutLog(item);
  const displayNotes = item.notes
    ? asStr(item.notes).replace(/^\[(CHECK_IN|CHECK_OUT)\]\s*/i, "")
    : null;

  return (
    <Card style={{ marginBottom: layout.stack, padding: layout.rowPadding }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm, flexWrap: "wrap" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap", flexShrink: 1 }}>
          <View
            style={{
              paddingHorizontal: space.sm,
              paddingVertical: space.xs,
              borderRadius: radius.full,
              backgroundColor: checkOut ? "rgba(245, 158, 11, 0.15)" : "rgba(34, 197, 94, 0.15)",
              borderWidth: 1,
              borderColor: checkOut ? "rgba(245, 158, 11, 0.4)" : "rgba(34, 197, 94, 0.4)",
            }}
          >
            <Text
              style={{
                color: checkOut ? colors.warning : colors.success,
                fontSize: 12.5, lineHeight: 17,
                fontWeight: "700",
                letterSpacing: 0.5,
              }}
            >
              {checkOut ? "CHECK OUT" : "CHECK IN"}
            </Text>
          </View>
          <StatusBadge label={statusLabel(item)} tone={statusTone(item)} />
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>
          {formatPktDate(when)} · {formatPktTime(when)}
        </Text>
      </View>
      <Text style={{ color: colors.text, marginTop: 8, fontWeight: "600" }}>
        {zoneName}
      </Text>
      {!!item.flagReason && (
        <Text style={{ color: colors.high, marginTop: 6, fontSize: 13 }}>
          {item.flagReason}
        </Text>
      )}
      {!!displayNotes && !item.flagReason && (
        <Text style={{ color: colors.textDim, marginTop: 6, fontSize: 13 }} numberOfLines={3}>
          {displayNotes}
        </Text>
      )}
    </Card>
  );
});

export function PunchLogList({ logs }: { logs: AttendanceLog[] }) {
  if (!logs.length) {
    return (
      <EmptyState
        icon={<Clock3 size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />}
        title="No punch history yet"
        message="Your check-ins and check-outs will appear here."
      />
    );
  }

  // Hardening B11: this list renders inside the attendance ScrollView, so
  // the old FlatList had scrollEnabled={false} — which disables windowing
  // entirely and mounted all 50 rows at once on the weakest GPUs. A plain
  // map over memoised rows has the same layout with none of the nested
  // VirtualizedList machinery (or its "nested lists" warning).
  return (
    <View>
      {logs.map((log) => (
        <PunchLogRow key={log.id} item={log} />
      ))}
    </View>
  );
}
