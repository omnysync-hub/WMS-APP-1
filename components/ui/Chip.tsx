import type { ReactNode } from "react";
import { Chip as PaperChip } from "react-native-paper";
import { colors, control, space } from "@/constants/theme";

/**
 * Real Material 3 filter chip (react-native-paper): secondaryContainer
 * selected fill with check mark (never colour-only), outline when
 * unselected, full shape, 48dp field target. Same props as production.
 */
export function Chip({
  label,
  selected,
  onPress,
  icon: chipIcon,
  disabled,
  accessibilityLabel,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  icon?: ReactNode;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <PaperChip
      mode="outlined"
      selected={!!selected}
      showSelectedCheck
      disabled={disabled}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      icon={chipIcon && !selected ? () => <>{chipIcon}</> : undefined}
      style={{
        minHeight: control.chip,
        borderRadius: control.chipRadius,
        backgroundColor: selected ? colors.secondaryContainer : "transparent",
        borderColor: selected ? "transparent" : colors.outline,
        justifyContent: "center",
      }}
      textStyle={{
        color: selected ? colors.onSecondaryContainer : colors.onSurfaceVariant,
        fontSize: 14,
        lineHeight: 19,
        fontWeight: selected ? "700" : "600",
        letterSpacing: 0.2,
        marginVertical: 0,
        paddingHorizontal: space.xs,
      }}
    >
      {label}
    </PaperChip>
  );
}
