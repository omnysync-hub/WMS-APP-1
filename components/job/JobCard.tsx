import { memo } from "react";
import { Linking, Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { useRouter } from "expo-router";
import { Phone, MapPin, Clock3 } from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/Button";
import { colors, radius, space, tapMin, type, icon, layout } from "@/constants/theme";
import { haptic } from "@/lib/haptics";
import { humanizeLabel, technicianJobStatus } from "@/lib/jobLineFormat";
import { formatPktDateTime } from "@/lib/pktTime";
import type { Job, JobStatus } from "@/types";

function nextActionHint(status: JobStatus): string {
  const view = technicianJobStatus(String(status));
  if (!view.showBadge) return "Done, tap to view";
  if (status === "Assigned") return "Accept to get started";
  if (status === "Accepted") return "Start when you arrive on site";
  if (status === "InProgress") return "Open to finish or request parts";
  if (status === "Paused") return "Resume when ready";
  if (status === "TechnicianReassigned") return "Reassigned, open the new job";
  return "Tap to open";
}

/**
 * Audit P5: memoised — the Jobs list used to re-render every mounted card
 * on any screen state change (acceptingId, selection, filter) because
 * renderItem/onAccept were fresh closures per render. With memo + stable
 * callbacks from the list, a card only re-renders when ITS job object,
 * accepting flag or handler actually changes.
 */
export const JobCard = memo(function JobCard({
  job,
  onAccept,
  accepting,
  entranceDelay,
}: {
  job: Job;
  onAccept?: (jobId: string) => void;
  accepting?: boolean;
  entranceDelay?: number;
}) {
  const router = useRouter();
  const name = job.customerName ?? job.customer?.name ?? "Customer";
  const rawAddress = job.address ?? job.customer?.addressText ?? job.customer?.address;
  const address = rawAddress?.trim() || "No address available";
  const phone = job.customerPhone ?? job.customer?.phone;
  const hint = nextActionHint(job.status);
  const statusView = technicianJobStatus(String(job.status));
  const pendingParts = Array.isArray(job.inventoryRequests)
    ? job.inventoryRequests.filter((r) => (r.status || "pending").toLowerCase() === "pending")
        .length
    : 0;
  const scheduled = job.createdAt;
  const scheduledDate = scheduled ? new Date(scheduled) : null;
  const scheduleLabel = scheduledDate && !Number.isNaN(scheduledDate.getTime())
    ? formatPktDateTime(scheduledDate)
    : "Time not set";

  const openJob = () => {
    void haptic.tap();
    router.push(`/jobs/${job.id}`);
  };

  return (
    <Card entranceDelay={entranceDelay} style={{ marginBottom: layout.stack }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md, alignItems: "flex-start" }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text maxFontSizeMultiplier={1.3} style={{ color: colors.text, fontWeight: "700", fontSize: 19, lineHeight: 25 }}>{name}</Text>
          <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: space.xs }}>
            {job.jobType ? `${humanizeLabel(job.jobType)}, ` : ""}{job.jobNumber}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: space.xs, flexShrink: 1, maxWidth: "48%" }}>
          {statusView.showBadge ? (
            <StatusBadge label={statusView.label} tone={job.status === "Assigned" ? "newJob" : undefined} friendly />
          ) : (
            <Text style={{ color: colors.success, fontWeight: "700", fontSize: 14 }}>Done</Text>
          )}
          {(job.assignments?.length || 0) > 1 ? (
            <Text style={{ color: colors.textMuted, fontSize: 13, lineHeight: 18 }}>{job.assignments!.length} technicians</Text>
          ) : null}
          {pendingParts > 0 ? (
            <Text style={{ color: colors.high, fontSize: 13, lineHeight: 18, fontWeight: "600" }}>
              {pendingParts} part request{pendingParts === 1 ? "" : "s"}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={{ gap: space.sm, marginTop: space.md }}>
        <View style={line}>
          <Clock3 size={icon.inline} strokeWidth={icon.stroke} color={colors.textDim} />
          <Text style={lineText}>{scheduleLabel}</Text>
        </View>
        <View style={line}>
          <MapPin size={icon.inline} strokeWidth={icon.stroke} color={colors.textDim} />
          <Text style={lineText} numberOfLines={3}>{address}</Text>
        </View>
        {phone ? (
          <View style={line}>
            <Phone size={icon.inline} strokeWidth={icon.stroke} color={colors.textDim} />
            <Text style={lineText}>{phone}</Text>
          </View>
        ) : null}
      </View>

      {/* A new job says it with the Accept button below. */}
      {job.status !== "Assigned" ? (
        <Text style={{ color: statusView.showBadge ? colors.focus : colors.success, marginTop: space.md, ...type.label }}>{hint}</Text>
      ) : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.lg }}>
        {phone ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Call ${name}`}
            onPress={() => {
                  void haptic.press();
                  Linking.openURL(`tel:${phone}`);
                }}
            style={action}
          >
            <Phone size={icon.inline} strokeWidth={icon.stroke} color={colors.text} />
            <Text style={actionText}>Call</Text>
          </PressableScale>
        ) : null}
        {(job.lat != null && job.lng != null) || Boolean(rawAddress?.trim()) ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Open map"
            onPress={() => {
                  void haptic.press();
                  const url =
                    job.lat != null && job.lng != null
                      ? `https://www.google.com/maps/dir/?api=1&destination=${job.lat},${job.lng}`
                      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
                  Linking.openURL(url);
                }}
            style={action}
          >
            <MapPin size={icon.inline} strokeWidth={icon.stroke} color={colors.text} />
            <Text style={actionText}>Map</Text>
          </PressableScale>
        ) : null}
        <PressableScale
          testID="job-card-details"
          accessibilityRole="button"
          accessibilityLabel={`View details for ${job.jobNumber}`}
          onPress={openJob}
          style={action}
        >
          <Text style={actionText}>Details</Text>
        </PressableScale>
      </View>

      {job.status === "Assigned" && onAccept ? (
        <View style={{ marginTop: space.md }}>
          <Button
            title="Accept job"
            size="md"
            loading={accepting}
            onPress={() => {
              void haptic.tap();
              onAccept(job.id);
            }}
          />
        </View>
      ) : null}
    </Card>
  );
});

const line = { flexDirection: "row" as const, gap: space.sm + 2, alignItems: "center" as const };
const lineText = { flex: 1, color: colors.text, fontSize: 15, lineHeight: 21 };
const action = {
  flexGrow: 1,
  flexBasis: 0,
  minWidth: 78,
  flexDirection: "row" as const,
  alignItems: "center" as const,
  justifyContent: "center" as const,
  gap: space.sm,
  backgroundColor: colors.surfaceElevated,
  minHeight: tapMin,
  borderRadius: radius.md,
};
const actionText = { color: colors.text, fontSize: 15, fontWeight: "700" as const };
