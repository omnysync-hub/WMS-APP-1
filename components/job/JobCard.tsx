import { memo } from "react";
import { Linking, Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { useRouter } from "expo-router";
import { Phone, MapPin, ChevronRight, Clock3 } from "lucide-react-native";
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
  if (view.label === "Done") return "Done — tap to view";
  if (status === "Assigned") return "Accept to get started";
  if (status === "Accepted") return "Start when you arrive on site";
  if (status === "InProgress") return "Open to finish or request parts";
  if (status === "Paused") return "Resume when ready";
  if (status === "TechnicianReassigned") return "Reassigned — open successor";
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
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            gap: space.sm,
            alignItems: "flex-start",
          }}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text maxFontSizeMultiplier={1.3} style={{ color: colors.text, fontWeight: "900", fontSize: 20, lineHeight: 26 }}>
              {job.jobNumber}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 5 }}>
              <Clock3 size={icon.inline} strokeWidth={icon.stroke} color={colors.textMuted} />
              <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: "700" }}>
                {scheduleLabel}
              </Text>
            </View>
          </View>
          <View style={{ alignItems: "flex-end", gap: 4, flexShrink: 1, maxWidth: "48%" }}>
            {statusView.showBadge ? (
              <StatusBadge label={statusView.label} friendly />
            ) : statusView.label === "Done" ? (
              <Text style={{ color: colors.success, fontWeight: "800", fontSize: 14 }}>Done</Text>
            ) : null}
            {(job.assignments?.length || 0) > 1 ? (
              <Text style={{ color: colors.textDim, fontSize: 12.5, lineHeight: 17, fontWeight: "700" }}>
                {job.assignments!.length} technician{job.assignments!.length === 1 ? "" : "s"}
              </Text>
            ) : null}
            {pendingParts > 0 ? (
              <Text style={{ color: colors.high, fontSize: 12.5, lineHeight: 17, fontWeight: "700" }}>
                {pendingParts} part request{pendingParts === 1 ? "" : "s"}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ height: 1, backgroundColor: colors.divider, marginVertical: space.lg }} />

        <Text style={{ color: colors.text, fontWeight: "900", fontSize: 18 }}>{name}</Text>
        {!!phone && (
          <Text style={{ color: colors.textMuted, marginTop: 5, fontSize: 14 }}>{phone}</Text>
        )}
        {job.jobType ? (
          <Text style={{ color: colors.primary, marginTop: space.sm, fontSize: 14, fontWeight: "800" }}>
            {humanizeLabel(job.jobType)}
          </Text>
        ) : null}

        <View
          style={{
            flexDirection: "row",
            gap: space.sm,
            marginTop: space.md,
            alignItems: "flex-start",
          }}
        >
          <MapPin size={icon.inline} strokeWidth={icon.stroke} color={colors.textDim} style={{ marginTop: 2 }} />
          <Text
            style={{ color: colors.textDim, fontSize: 14, flex: 1, lineHeight: 18 }}
            numberOfLines={3}
          >
            {address}
          </Text>
        </View>

        <Text
          style={{
            color: statusView.label === "Done" ? colors.success : colors.primary,
            marginTop: space.md,
            ...type.label,
          }}
        >
          {hint}
        </Text>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: space.sm,
            marginTop: space.md,
            paddingTop: space.md,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          <View style={{ flexDirection: "row", gap: space.sm }}>
            {!!phone && (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Call ${name}`}
                onPress={() => {
                  void haptic.press();
                  Linking.openURL(`tel:${phone}`);
                }}
                style={chip}
              >
                <Phone size={icon.inline} strokeWidth={icon.stroke} color={colors.primary} />
                <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>Call</Text>
              </PressableScale>
            )}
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
                style={chip}
              >
                <MapPin size={icon.inline} strokeWidth={icon.stroke} color={colors.primary} />
                <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>Map</Text>
              </PressableScale>
            ) : null}
          </View>
          <PressableScale
            testID="job-card-details"
            accessibilityRole="button"
            accessibilityLabel={`View details for ${job.jobNumber}`}
            onPress={openJob}
            style={[chip, { backgroundColor: colors.primary }]}
          >
            <Text style={{ color: "#fff", fontSize: 14, fontWeight: "900" }}>Details</Text>
            <ChevronRight size={icon.inline} strokeWidth={2.6} color="#fff" />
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

const chip = {
  flexDirection: "row" as const,
  alignItems: "center" as const,
  gap: 6,
  backgroundColor: colors.surfaceElevated,
  paddingHorizontal: space.md,
  minHeight: tapMin,
  borderRadius: radius.full,
};
