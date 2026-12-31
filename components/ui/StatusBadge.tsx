import { Text, View } from "react-native";
import { colors, radius, space } from "@/constants/theme";

const MAP: Record<string, string> = {
  Assigned: colors.high,
  newJob: "#FB7185",
  Accepted: "#34D399",
  InProgress: "#60A5FA",
  "In progress": "#60A5FA",
  "Partially completed": colors.high,
  Reassigned: colors.textMuted,
  Paused: colors.textDim,
  AwaitingFeedback: colors.high,
  CompletedPendingVerification: colors.success,
  Finalized: colors.success,
  Verified: colors.success,
  TechnicianReassigned: colors.textDim,
  Cancelled: colors.textDim,
  Completed: colors.success,
  Pending: colors.high,
  Approved: colors.success,
  Rejected: colors.danger,
  urgent: colors.urgent,
  high: colors.high,
  normal: "#34D399",
  low: colors.textDim,
  pending: colors.high,
  accepted: colors.success,
  rejected: colors.danger,
  acknowledged: "#34D399",
  approved: colors.success,
  cancelled: colors.textMuted,
};

const FRIENDLY: Record<string, string> = {
  Assigned: "New job",
  Accepted: "Accepted",
  InProgress: "Working",
  Paused: "Paused",
  AwaitingFeedback: "Feedback next",
  CompletedPendingVerification: "Done",
  Finalized: "Done",
  Verified: "Done",
  TechnicianReassigned: "Reassigned",
  Cancelled: "Cancelled",
  Completed: "Done",
  pending: "Waiting",
  accepted: "Accepted",
  rejected: "Declined",
  acknowledged: "Seen",
};

/**
 * Status pill: dot + label, one geometry everywhere. The dot keeps the
 * state readable at a glance outdoors; the label keeps it unambiguous.
 */
export function StatusBadge({
  label,
  tone,
  friendly,
}: {
  label: string;
  tone?: string;
  friendly?: boolean;
}) {
  const raw = MAP[tone ?? label] ?? colors.textMuted;
  const bg = typeof raw === "string" ? raw : colors.textMuted;
  const text = friendly ? FRIENDLY[label] ?? String(label ?? "") : String(label ?? "");
  return (
    <View
      accessibilityLabel={`Status: ${text || "unknown"}`}
      style={{
        backgroundColor: `${bg}24`,
        borderColor: `${bg}59`,
        borderWidth: 1,
        paddingHorizontal: space.md,
        paddingVertical: 6,
        minHeight: 30,
        borderRadius: radius.full,
        alignSelf: "flex-start",
        maxWidth: "100%",
        flexShrink: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
      }}
    >
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 4,
          backgroundColor: bg,
          borderWidth: 1.5,
          borderColor: `${bg}40`,
        }}
      />
      <Text
        maxFontSizeMultiplier={1.3}
        style={{ color: bg, fontSize: 12.5, lineHeight: 17, fontWeight: "800", letterSpacing: 0.2, flexShrink: 1 }}
      >
        {text || "—"}
      </Text>
    </View>
  );
}
