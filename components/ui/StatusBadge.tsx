import { Text, View } from "react-native";
import { Badge } from "@/components/ui/reusables/badge";
import { colors, radius, space } from "@/constants/theme";

const MAP: Record<string, string> = {
  Assigned: colors.high,
  Accepted: colors.primary,
  InProgress: colors.secondary,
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
  normal: colors.primary,
  low: colors.textDim,
  pending: colors.high,
  accepted: colors.success,
  rejected: colors.danger,
  acknowledged: colors.primary,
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
 * Status pill on Reusables Badge: dot + label, one geometry everywhere. The dot keeps the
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
  const raw = MAP[tone ?? label] ?? colors.surfaceElevated;
  const bg = typeof raw === "string" ? raw : colors.surfaceElevated;
  const text = friendly ? FRIENDLY[label] ?? String(label ?? "") : String(label ?? "");
  return (
    <Badge
      variant="outline"
      accessibilityLabel={`Status: ${text || "unknown"}`}
      className="min-h-[30px] max-w-full shrink px-3 py-1.5"
      style={{ backgroundColor: `${bg}24`, borderColor: `${bg}59` }}
    >
      <View
        style={{
          width: 7, height: 7, borderRadius: 4,
          backgroundColor: bg, borderWidth: 1.5, borderColor: `${bg}40`,
        }}
      />
      <Text
        maxFontSizeMultiplier={1.3}
        style={{ color: bg, fontSize: 12.5, lineHeight: 17, fontWeight: "800", letterSpacing: 0.2, flexShrink: 1 }}
      >
        {text || "—"}
      </Text>
    </Badge>
  );
}
