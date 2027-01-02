import { memo } from "react";
import { Text, View } from "react-native";
import { BadgePercent, Bell, Briefcase, Check, PackageCheck } from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { IconTile } from "@/components/ui/Look";
import { colors, icon, layout, space } from "@/constants/theme";
import { friendlyDispatchCopy, friendlyPriority } from "@/lib/friendlyDispatch";
import { formatPktDateTime } from "@/lib/pktTime";
import type { DispatchRequest } from "@/types";

// Hardening B8: memoised — the requests list polls every 20s and the
// parent re-renders on every busyId change; without memo every poll
// re-rendered every card on the weakest GPUs.
export const RequestCard = memo(function RequestCard({
  request,
  busy,
  onAccept,
  onDecline,
  onAck,
}: {
  request: DispatchRequest;
  busy?: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onAck: () => void;
}) {
  const pending = request.actionStatus === "pending";
  const urgent = request.priority === "urgent" || request.priority === "high";
  const copy = friendlyDispatchCopy(request.title, request.body);
  const sender =
    request.senderRole === "storekeeper"
      ? "Store"
      : request.senderRole === "accountant"
        ? "Accounts"
        : request.senderName ?? "Office";

  const Icon = request.type === "JOB_DISPATCH" ? Briefcase : /part|stock|inventory/i.test(`${request.type} ${copy.title}`) ? PackageCheck : /discount/i.test(`${request.type} ${copy.title}`) ? BadgePercent : Bell;
  const priority = friendlyPriority(request.priority);

  return (
    <Card style={{ marginBottom: layout.stack, padding: layout.rowPadding }}>
      <View style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
        <IconTile><Icon size={icon.row} strokeWidth={icon.stroke} color={colors.focus} /></IconTile>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.sm }}>
            <Text style={{ color: colors.text, fontWeight: "700", flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22 }}>{copy.title}</Text>
            {!pending ? <StatusBadge label={request.actionStatus} friendly /> : priority !== "Normal" ? <StatusBadge label={priority} tone={urgent ? "newJob" : "low"} /> : null}
          </View>
          <Text style={{ color: colors.textMuted, marginTop: 2, fontSize: 15, lineHeight: 21 }}>{copy.body}</Text>
          <Text style={{ color: colors.textDim, marginTop: space.sm, fontSize: 13, lineHeight: 18 }}>{sender}, {formatPktDateTime(request.createdAt)}</Text>
        </View>
      </View>

      {pending && request.actionRequired ? (
        <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.lg }}>
          {request.type === "JOB_DISPATCH" ? (
            <>
              <View style={{ flex: 3 }}><Button title="Accept" loading={busy} onPress={onAccept} /></View>
              <View style={{ flex: 2 }}><Button title="Decline" variant="decline" loading={busy} onPress={onDecline} /></View>
            </>
          ) : (
            <View style={{ flex: 1 }}><Button title="Got it" variant="outline" loading={busy} onPress={onAck} icon={<Check size={icon.inline} strokeWidth={icon.stroke} color={colors.text} />} /></View>
          )}
        </View>
      ) : null}
    </Card>
  );
});
