import type { ReactNode } from "react";
import { Text } from "react-native";
import Animated, { ZoomIn, ReduceMotion } from "react-native-reanimated";
import { Check } from "lucide-react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { colors, control, icon, motion, space } from "@/constants/theme";

/**
 * Selectable filter/choice chip. Selected state is never colour-only:
 * it also gains a check mark and heavier label (similarity + visibility
 * of system status), and the target stays a full 48dp tall.
 */
export function Chip({
  label,
  selected,
  onPress,
  icon: chipIcon,
  disabled,
  accessibilityLabel,
  light,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  icon?: ReactNode;
  disabled?: boolean;
  accessibilityLabel?: string;
  /** Selected turns white, with no tick: for filter rows. */
  light?: boolean;
}) {
  return (
    <PressableScale
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: control.chip,
        paddingHorizontal: space.lg,
        borderRadius: control.chipRadius,
        borderWidth: 1.5,
        borderColor: selected ? (light ? colors.text : colors.primary) : colors.border,
        backgroundColor: selected ? (light ? colors.text : colors.primary) : light ? "transparent" : colors.surface,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: space.sm,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {selected && !light ? (
        <Animated.View
          entering={ZoomIn.springify()
            .damping(motion.springPop.damping)
            .stiffness(motion.springPop.stiffness)
            .mass(motion.springPop.mass)
            .reduceMotion(ReduceMotion.System)}
        >
          <Check size={icon.inline} color={colors.onPrimary} strokeWidth={2.6} />
        </Animated.View>
      ) : (
        chipIcon
      )}
      <Text
        maxFontSizeMultiplier={1.3}
        style={{
          color: selected ? (light ? colors.background : colors.onPrimary) : colors.text,
          fontSize: 14,
          lineHeight: 19,
          fontWeight: selected ? "800" : "600",
          letterSpacing: 0.1,
          flexShrink: 1,
        }}
      >
        {label}
      </Text>
    </PressableScale>
  );
}
