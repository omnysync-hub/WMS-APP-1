import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CheckCircle2, PauseCircle, Play, ThumbsUp, RotateCcw } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { colors, icon, layout, space } from "@/constants/theme";
import type { JobStatus } from "@/types";

export function JobActionToolbar({
  status,
  loading,
  onAccept,
  onStart,
  onResume,
  onPause,
  onComplete,
}: {
  status: JobStatus;
  loading?: boolean;
  onAccept: () => void;
  onStart: () => void;
  onResume: () => void;
  onPause: () => void;
  onComplete: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        paddingHorizontal: layout.screen,
        paddingTop: space.md,
        // Keep the action buttons clear of the system navigation / gesture
        // area: at least the original 28px, more when the device reports a
        // bottom inset (same defect class as the tab bar fix).
        paddingBottom: Math.max(28, insets.bottom + 12),
        backgroundColor: colors.background,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
        gap: space.sm,
      }}
    >
      {status === "Assigned" && (
        <Button
          testID="job-accept"
          title="Accept this job"
          size="lg"
          loading={loading}
          onPress={onAccept}
          icon={<ThumbsUp size={icon.control} strokeWidth={icon.stroke} color="#fff" />}
        />
      )}
      {status === "Accepted" && (
        <Button
          testID="job-start"
          title="I'm on site — start"
          size="lg"
          loading={loading}
          onPress={onStart}
          icon={<Play size={icon.control} strokeWidth={icon.stroke} color="#fff" />}
        />
      )}
      {status === "Paused" && (
        <Button
          testID="job-resume"
          title="Resume work"
          size="lg"
          loading={loading}
          onPress={onResume}
          icon={<RotateCcw size={icon.control} strokeWidth={icon.stroke} color="#fff" />}
        />
      )}
      {status === "InProgress" && (
        <>
          <Button
            testID="job-finish"
            title="Finish & take payment"
            size="lg"
            loading={loading}
            onPress={onComplete}
            icon={<CheckCircle2 size={icon.control} strokeWidth={icon.stroke} color="#fff" />}
          />
          <Button
            testID="job-pause"
            title="Pause for today"
            variant="secondary"
            loading={loading}
            onPress={onPause}
            icon={<PauseCircle size={icon.control} strokeWidth={icon.stroke} color={colors.text} />}
          />
        </>
      )}
    </View>
  );
}
